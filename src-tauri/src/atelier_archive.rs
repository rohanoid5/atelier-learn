use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::compiler::now_timestamp;
use crate::manifest_schema::{
    is_valid_book_entity_id, validate_blueprint_semantics, validate_chapter_semantics,
    validate_manifest_semantics, BookBlueprint, ChapterManifest, CourseFormat, CourseManifest,
    CourseRequest,
};
use crate::widget_compiler::compile_tsx_widget;

const ARCHIVE_FORMAT: &str = "atelier-course-archive";
const ARCHIVE_VERSION: &str = "1.0";
const MAX_ARCHIVE_FILES: usize = 400;
const MAX_ARCHIVE_TOTAL_BYTES: u64 = 20 * 1024 * 1024; // 20 MiB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtelierArchiveMetadata {
    pub format: String,
    pub version: String,
    pub slug: String,
    #[serde(default)]
    pub course_format: CourseFormat,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub topic: Option<String>,
    pub exported_at: String,
    pub has_request: bool,
    pub has_manifest: bool,
    #[serde(default)]
    pub has_book: bool,
    #[serde(default)]
    pub chapter_ids: Vec<String>,
    pub widget_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveExportReport {
    pub slug: String,
    pub archive_path: String,
    pub has_request: bool,
    pub has_manifest: bool,
    #[serde(default)]
    pub has_book: bool,
    #[serde(default)]
    pub chapter_count: usize,
    pub widget_count: usize,
    pub bytes_written: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveImportReport {
    pub status: String,
    pub slug: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub topic: Option<String>,
    pub has_request: bool,
    pub has_manifest: bool,
    #[serde(default)]
    pub has_book: bool,
    #[serde(default)]
    pub chapter_count: usize,
    pub widget_count: usize,
    pub installed_path: String,
}

fn is_valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn is_valid_widget_ident(name: &str) -> bool {
    let mut bytes = name.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_allowed_archive_dir(name: &str) -> bool {
    if name.is_empty()
        || !name.ends_with('/')
        || name.starts_with('/')
        || name.contains("..")
        || name.contains('\\')
        || name.contains('\0')
    {
        return false;
    }
    if name == "widgets/" || name == "chapters/" {
        return true;
    }
    if let Some(rest) = name.strip_prefix("chapters/") {
        let trimmed = rest.trim_end_matches('/');
        if let Some((chapter_id, sub)) = trimmed.split_once('/') {
            return is_valid_book_entity_id(chapter_id) && sub == "widgets";
        }
        return is_valid_book_entity_id(trimmed);
    }
    false
}

fn is_allowed_archive_entry(name: &str) -> bool {
    if name.is_empty()
        || name.starts_with('/')
        || name.contains("..")
        || name.contains('\\')
        || name.contains('\0')
    {
        return false;
    }

    match name {
        "atelier-archive.json"
        | "request.json"
        | "manifest.json"
        | "book.json"
        | "widgets/index.ts" => true,
        other => {
            if let Some(rest) = other.strip_prefix("widgets/") {
                if rest.contains('/') {
                    return false;
                }
                if let Some(stem) = rest.strip_suffix(".tsx") {
                    return is_valid_widget_ident(stem);
                }
                return false;
            }
            if let Some(rest) = other.strip_prefix("chapters/") {
                let Some((chapter_id, inner)) = rest.split_once('/') else {
                    return false;
                };
                if !is_valid_book_entity_id(chapter_id) {
                    return false;
                }
                if inner == "manifest.json" || inner == "widgets/index.ts" {
                    return true;
                }
                if let Some(widget_file) = inner.strip_prefix("widgets/") {
                    if widget_file.contains('/') {
                        return false;
                    }
                    if let Some(stem) = widget_file.strip_suffix(".tsx") {
                        return is_valid_widget_ident(stem);
                    }
                }
            }
            false
        }
    }
}

fn resolve_confined_source_course_dir(
    course_roots: &[PathBuf],
    slug: &str,
) -> Result<PathBuf, String> {
    if !is_valid_slug(slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }

    for root in course_roots {
        if !root.exists() {
            continue;
        }
        let canonical_root = fs::canonicalize(root)
            .map_err(|e| format!("Failed to canonicalize courses root: {e}"))?;
        let candidate_dir = canonical_root.join(slug);
        match fs::symlink_metadata(&candidate_dir) {
            Err(err) if err.kind() == ErrorKind::NotFound => continue,
            Err(err) => {
                return Err(format!("Failed to inspect course directory \"{slug}\": {err}"));
            }
            Ok(_) => {}
        }
        let canonical_dir = fs::canonicalize(&candidate_dir)
            .map_err(|e| format!("Failed to canonicalize course directory: {e}"))?;
        if !canonical_dir.starts_with(&canonical_root) || !canonical_dir.is_dir() {
            return Err(format!(
                "Course \"{slug}\" directory escapes confined courses root"
            ));
        }
        let has_any = canonical_dir.join("manifest.json").is_file()
            || canonical_dir.join("book.json").is_file()
            || canonical_dir.join("request.json").is_file()
            || canonical_dir.join("widgets").is_dir();
        if has_any {
            return Ok(canonical_dir);
        }
    }

    Err(format!("Course \"{slug}\" not found in local course directories"))
}

fn read_confined_regular_file(course_dir: &Path, path: &Path) -> Result<Vec<u8>, String> {
    let canonical = fs::canonicalize(path)
        .map_err(|e| format!("Failed to canonicalize {}: {e}", path.display()))?;
    if !canonical.starts_with(course_dir) || !canonical.is_file() {
        return Err(format!(
            "Refusing to archive path outside confined course directory: {}",
            path.display()
        ));
    }
    fs::read(&canonical).map_err(|e| format!("Failed to read {}: {e}", canonical.display()))
}

fn collect_widgets_from_dir(
    course_dir: &Path,
    widgets_dir: &Path,
    rel_prefix: &str,
    entries: &mut BTreeMap<String, Vec<u8>>,
    widget_files: &mut Vec<String>,
) -> Result<(), String> {
    if !widgets_dir.is_dir() {
        return Ok(());
    }
    let mut paths: Vec<PathBuf> = fs::read_dir(widgets_dir)
        .map_err(|e| format!("Failed to read {rel_prefix}widgets directory: {e}"))?
        .filter_map(|r| r.ok().map(|e| e.path()))
        .collect();
    paths.sort();

    for p in paths {
        let Some(file_name) = p.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        let rel_name = format!("{rel_prefix}widgets/{file_name}");
        if !is_allowed_archive_entry(&rel_name) {
            continue;
        }
        let bytes = read_confined_regular_file(course_dir, &p)?;
        if file_name.ends_with(".tsx") {
            widget_files.push(rel_name.clone());
        }
        entries.insert(rel_name, bytes);
    }
    Ok(())
}

/// Packages a course or Interactive Book's editable source files (`request.json`,
/// `manifest.json` or `book.json` + `chapters/*/manifest.json`, `widgets/*.tsx`,
/// plus `atelier-archive.json`) into a portable `.atelier` ZIP archive for sharing
/// between desktop authors.
pub fn export_atelier_archive_with_roots(
    slug: &str,
    output_path: &Path,
    course_roots: &[PathBuf],
) -> Result<ArchiveExportReport, String> {
    let course_dir = resolve_confined_source_course_dir(course_roots, slug)?;
    let mut entries = BTreeMap::<String, Vec<u8>>::new();

    let request_path = course_dir.join("request.json");
    let has_request = request_path.is_file();
    let mut topic: Option<String> = None;

    if has_request {
        let bytes = read_confined_regular_file(&course_dir, &request_path)?;
        if let Ok(req) = serde_json::from_slice::<CourseRequest>(&bytes) {
            topic = Some(req.topic);
        }
        entries.insert("request.json".to_string(), bytes);
    }

    let book_path = course_dir.join("book.json");
    let has_book = book_path.is_file();
    let manifest_path = course_dir.join("manifest.json");
    let has_manifest = manifest_path.is_file();

    if has_book && has_manifest {
        return Err(format!(
            "Course \"{slug}\" cannot contain both book.json and manifest.json."
        ));
    }

    let mut chapter_ids = Vec::new();
    let mut widget_files = Vec::new();

    if has_book {
        let bytes = read_confined_regular_file(&course_dir, &book_path)?;
        let book: BookBlueprint = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Invalid book.json in course \"{slug}\": {e}"))?;
        let errors = validate_blueprint_semantics(&book, slug);
        if !errors.is_empty() {
            return Err(format!(
                "Cannot archive invalid book \"{slug}\": {}",
                errors.join("; ")
            ));
        }
        topic = Some(book.request.topic.clone());
        entries.insert("book.json".to_string(), bytes);

        let chapters_root = course_dir.join("chapters");
        if chapters_root.is_dir() {
            for chapter in &book.chapters {
                let ch_dir = chapters_root.join(&chapter.id);
                let ch_manifest = ch_dir.join("manifest.json");
                if !ch_manifest.is_file() {
                    continue;
                }
                let ch_bytes = read_confined_regular_file(&course_dir, &ch_manifest)?;
                let rel_manifest = format!("chapters/{}/manifest.json", chapter.id);
                entries.insert(rel_manifest, ch_bytes);
                chapter_ids.push(chapter.id.clone());

                let rel_prefix = format!("chapters/{}/", chapter.id);
                collect_widgets_from_dir(
                    &course_dir,
                    &ch_dir.join("widgets"),
                    &rel_prefix,
                    &mut entries,
                    &mut widget_files,
                )?;
            }
        }
    } else if has_manifest {
        let bytes = read_confined_regular_file(&course_dir, &manifest_path)?;
        if let Ok(manifest) = serde_json::from_slice::<CourseManifest>(&bytes) {
            topic = Some(manifest.request.topic);
        }
        entries.insert("manifest.json".to_string(), bytes);
    }

    if !has_book {
        collect_widgets_from_dir(
            &course_dir,
            &course_dir.join("widgets"),
            "",
            &mut entries,
            &mut widget_files,
        )?;
    }

    if !has_request && !has_manifest && !has_book && widget_files.is_empty() {
        return Err(format!(
            "Course \"{slug}\" has no request.json, manifest.json, book.json, or widgets to archive."
        ));
    }

    let metadata = AtelierArchiveMetadata {
        format: ARCHIVE_FORMAT.to_string(),
        version: ARCHIVE_VERSION.to_string(),
        slug: slug.to_string(),
        course_format: if has_book {
            CourseFormat::Book
        } else {
            CourseFormat::Sprint
        },
        topic,
        exported_at: now_timestamp(),
        has_request,
        has_manifest,
        has_book,
        chapter_ids: chapter_ids.clone(),
        widget_files: widget_files.clone(),
    };
    let meta_json = serde_json::to_string_pretty(&metadata)
        .map_err(|e| format!("Failed to serialize archive metadata: {e}"))?;
    entries.insert(
        "atelier-archive.json".to_string(),
        format!("{meta_json}\n").into_bytes(),
    );

    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directory for archive: {e}"))?;
        }
    }

    let file = File::create(output_path)
        .map_err(|e| format!("Failed to create archive {}: {e}", output_path.display()))?;
    let mut writer = ZipWriter::new(file);
    let zip_options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for (name, bytes) in entries {
        writer
            .start_file(&name, zip_options)
            .map_err(|e| format!("Failed to add {name} to archive: {e}"))?;
        writer
            .write_all(&bytes)
            .map_err(|e| format!("Failed to write {name} into archive: {e}"))?;
    }

    let finished = writer
        .finish()
        .map_err(|e| format!("Failed to finalize .atelier archive: {e}"))?;
    let bytes_written = finished.metadata().map(|m| m.len()).unwrap_or(0);

    Ok(ArchiveExportReport {
        slug: slug.to_string(),
        archive_path: output_path.to_string_lossy().into_owned(),
        has_request,
        has_manifest,
        has_book,
        chapter_count: chapter_ids.len(),
        widget_count: widget_files.len(),
        bytes_written,
    })
}

/// Validates and extracts a `.atelier` portable course or book archive into
/// `<target_courses_root>/<slug>/` with strict zip-slip, schema, and `oxc`
/// widget compilation checks before any files are written.
pub fn import_atelier_archive_into_root(
    archive_path: &Path,
    target_courses_root: &Path,
    overwrite: bool,
) -> Result<ArchiveImportReport, String> {
    let file = File::open(archive_path)
        .map_err(|e| format!("Failed to open archive {}: {e}", archive_path.display()))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("Invalid .atelier ZIP archive: {e}"))?;

    if archive.len() == 0 {
        return Err("Archive is empty.".to_string());
    }
    if archive.len() > MAX_ARCHIVE_FILES {
        return Err(format!(
            "Archive exceeds maximum allowed file count ({MAX_ARCHIVE_FILES})."
        ));
    }

    let mut extracted = BTreeMap::<String, Vec<u8>>::new();
    let mut total_bytes = 0u64;

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("Failed to read archive entry #{idx}: {e}"))?;
        let name = entry
            .name()
            .map_err(|e| format!("Invalid UTF-8 entry name in archive: {e}"))?
            .into_owned();
        if entry.is_dir() {
            if !is_allowed_archive_dir(&name) {
                return Err(format!("Unexpected directory entry in archive: \"{name}\""));
            }
            continue;
        }
        if !is_allowed_archive_entry(&name) {
            return Err(format!(
                "Archive contains disallowed or unsafe entry path: \"{name}\""
            ));
        }

        let mut buf = Vec::new();
        let mut limited = (&mut entry).take(MAX_ARCHIVE_TOTAL_BYTES.saturating_sub(total_bytes) + 1);
        limited
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to decompress archive entry \"{name}\": {e}"))?;
        total_bytes = total_bytes.saturating_add(buf.len() as u64);
        if total_bytes > MAX_ARCHIVE_TOTAL_BYTES {
            return Err("Archive exceeds maximum uncompressed size limit (20 MiB).".to_string());
        }

        extracted.insert(name, buf);
    }

    let metadata: Option<AtelierArchiveMetadata> = match extracted.get("atelier-archive.json") {
        Some(bytes) => {
            let parsed: AtelierArchiveMetadata = serde_json::from_slice(bytes)
                .map_err(|e| format!("Invalid atelier-archive.json metadata: {e}"))?;
            if parsed.format != ARCHIVE_FORMAT {
                return Err(format!(
                    "Unsupported archive format \"{}\" (expected \"{ARCHIVE_FORMAT}\")",
                    parsed.format
                ));
            }
            Some(parsed)
        }
        None => None,
    };

    let parsed_request: Option<CourseRequest> = match extracted.get("request.json") {
        Some(bytes) => Some(
            serde_json::from_slice::<CourseRequest>(bytes)
                .map_err(|e| format!("Invalid request.json in archive: {e}"))?,
        ),
        None => None,
    };

    let parsed_manifest: Option<CourseManifest> = match extracted.get("manifest.json") {
        Some(bytes) => Some(
            serde_json::from_slice::<CourseManifest>(bytes)
                .map_err(|e| format!("Invalid manifest.json in archive: {e}"))?,
        ),
        None => None,
    };

    let parsed_book: Option<BookBlueprint> = match extracted.get("book.json") {
        Some(bytes) => Some(
            serde_json::from_slice::<BookBlueprint>(bytes)
                .map_err(|e| format!("Invalid book.json in archive: {e}"))?,
        ),
        None => None,
    };

    if parsed_book.is_some() && parsed_manifest.is_some() {
        return Err("Archive cannot contain both book.json and manifest.json.".to_string());
    }

    if parsed_request.is_none() && parsed_manifest.is_none() && parsed_book.is_none() {
        return Err(
            "Archive must contain at least request.json, manifest.json, or book.json.".to_string(),
        );
    }

    // Resolve and cross-check slug across book, manifest, request, and archive metadata.
    let slug = parsed_book
        .as_ref()
        .map(|b| b.request.slug.clone())
        .or_else(|| parsed_manifest.as_ref().map(|m| m.request.slug.clone()))
        .or_else(|| parsed_request.as_ref().map(|r| r.slug.clone()))
        .or_else(|| metadata.as_ref().map(|m| m.slug.clone()))
        .ok_or_else(|| "Archive is missing a valid course slug.".to_string())?;

    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug in archive: {slug}"));
    }
    if let Some(ref req) = parsed_request {
        if req.slug != slug {
            return Err(format!(
                "Archive slug mismatch: request.json has \"{}\", expected \"{slug}\"",
                req.slug
            ));
        }
    }
    if let Some(ref meta) = metadata {
        if meta.slug != slug {
            return Err(format!(
                "Archive slug mismatch: atelier-archive.json has \"{}\", expected \"{slug}\"",
                meta.slug
            ));
        }
    }

    if let Some(ref manifest) = parsed_manifest {
        let errors = validate_manifest_semantics(manifest, &slug);
        if !errors.is_empty() {
            return Err(format!(
                "Archive manifest validation failed: {}",
                errors.join("; ")
            ));
        }
    }

    let mut chapter_count = 0usize;
    if let Some(ref book) = parsed_book {
        let errors = validate_blueprint_semantics(book, &slug);
        if !errors.is_empty() {
            return Err(format!(
                "Archive book.json validation failed: {}",
                errors.join("; ")
            ));
        }
        for (name, bytes) in &extracted {
            if let Some(rest) = name.strip_prefix("chapters/") {
                if let Some(chapter_id) = rest.strip_suffix("/manifest.json") {
                    let Some(chapter_def) = book.chapters.iter().find(|c| c.id == chapter_id) else {
                        return Err(format!(
                            "Archive contains chapter \"{chapter_id}\" not declared in book.json"
                        ));
                    };
                    let ch_manifest: ChapterManifest =
                        serde_json::from_slice(bytes).map_err(|e| {
                            format!("Invalid chapters/{chapter_id}/manifest.json in archive: {e}")
                        })?;
                    let ch_errors = validate_chapter_semantics(&ch_manifest, &slug, chapter_def);
                    if !ch_errors.is_empty() {
                        return Err(format!(
                            "Archive chapter \"{chapter_id}\" validation failed: {}",
                            ch_errors.join("; ")
                        ));
                    }
                    chapter_count += 1;
                }
            }
        }
    } else if extracted.keys().any(|k| k.starts_with("chapters/")) {
        return Err(
            "Archive contains chapters/ entries without a root book.json blueprint.".to_string(),
        );
    }

    // Validate every widgets/*.tsx and chapters/*/widgets/*.tsx with oxc before extracting!
    let mut widget_count = 0usize;
    for (name, bytes) in &extracted {
        let is_root_widget = name.starts_with("widgets/") && name.ends_with(".tsx");
        let is_chapter_widget =
            name.starts_with("chapters/") && name.contains("/widgets/") && name.ends_with(".tsx");
        if is_root_widget || is_chapter_widget {
            let file_name = name.rsplit('/').next().unwrap_or(name);
            let source = std::str::from_utf8(bytes)
                .map_err(|_| format!("Widget {name} is not valid UTF-8"))?;
            if let Err(diags) = compile_tsx_widget(source, file_name) {
                return Err(format!(
                    "Archive widget {name} failed safety/syntax check:\n{}",
                    diags.join("\n")
                ));
            }
            widget_count += 1;
        }
    }

    let topic = parsed_book
        .as_ref()
        .map(|b| b.request.topic.clone())
        .or_else(|| parsed_manifest.as_ref().map(|m| m.request.topic.clone()))
        .or_else(|| parsed_request.as_ref().map(|r| r.topic.clone()))
        .or_else(|| metadata.and_then(|m| m.topic));

    fs::create_dir_all(target_courses_root)
        .map_err(|e| format!("Failed to create courses root directory: {e}"))?;
    let target_course_dir = target_courses_root.join(&slug);

    if target_course_dir.exists() && !overwrite {
        return Ok(ArchiveImportReport {
            status: "conflict".to_string(),
            slug,
            topic,
            has_request: parsed_request.is_some(),
            has_manifest: parsed_manifest.is_some(),
            has_book: parsed_book.is_some(),
            chapter_count,
            widget_count,
            installed_path: target_course_dir.to_string_lossy().into_owned(),
        });
    }

    if target_course_dir.exists() {
        fs::remove_dir_all(&target_course_dir)
            .map_err(|e| format!("Failed to replace existing course \"{slug}\": {e}"))?;
    }
    fs::create_dir_all(&target_course_dir)
        .map_err(|e| format!("Failed to create course directory for \"{slug}\": {e}"))?;

    for (name, bytes) in &extracted {
        if name == "atelier-archive.json" {
            continue;
        }
        let dest = target_course_dir.join(name);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent dir for {name}: {e}"))?;
        }
        fs::write(&dest, bytes)
            .map_err(|e| format!("Failed to extract {name}: {e}"))?;
    }

    Ok(ArchiveImportReport {
        status: "imported".to_string(),
        slug,
        topic,
        has_request: parsed_request.is_some(),
        has_manifest: parsed_manifest.is_some(),
        has_book: parsed_book.is_some(),
        chapter_count,
        widget_count,
        installed_path: target_course_dir.to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static ARCHIVE_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let id = ARCHIVE_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "atelier-archive-{prefix}-{}-{id}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("create temp dir");
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn round_trips_editable_course_archive_export_and_import() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let source_courses = workspace_root.join("courses");

        let temp = TempDir::new("roundtrip");
        let archive_file = temp.path.join("bayesian-ab-testing.atelier");
        let dest_courses = temp.path.join("appdata-courses");

        let export_report = export_atelier_archive_with_roots(
            "bayesian-ab-testing",
            &archive_file,
            &[source_courses],
        )
        .expect("export .atelier archive should succeed");

        assert_eq!(export_report.slug, "bayesian-ab-testing");
        assert!(export_report.has_request);
        assert!(export_report.has_manifest);
        assert!(export_report.widget_count >= 1);
        assert!(export_report.bytes_written > 0);
        assert!(archive_file.is_file());

        // First import succeeds
        let import_report =
            import_atelier_archive_into_root(&archive_file, &dest_courses, false)
                .expect("import .atelier archive should succeed");
        assert_eq!(import_report.status, "imported");
        assert_eq!(import_report.slug, "bayesian-ab-testing");
        assert!(import_report.has_manifest);
        assert!(import_report.widget_count >= 1);
        assert!(dest_courses
            .join("bayesian-ab-testing")
            .join("manifest.json")
            .is_file());
        assert!(dest_courses
            .join("bayesian-ab-testing")
            .join("widgets")
            .join("BetaPosteriorExplorer.tsx")
            .is_file());

        // Second import without overwrite returns conflict
        let conflict_report =
            import_atelier_archive_into_root(&archive_file, &dest_courses, false)
                .expect("conflict check should return Ok(conflict)");
        assert_eq!(conflict_report.status, "conflict");

        // Second import with overwrite=true succeeds
        let overwrite_report =
            import_atelier_archive_into_root(&archive_file, &dest_courses, true)
                .expect("overwrite import should succeed");
        assert_eq!(overwrite_report.status, "imported");
    }

    #[test]
    fn rejects_zip_slip_and_malicious_widget_imports() {
        let temp = TempDir::new("malicious");
        let dest_courses = temp.path.join("appdata-courses");

        // 1. Zip-slip traversal entry
        let slip_zip = temp.path.join("slip.atelier");
        {
            let f = File::create(&slip_zip).unwrap();
            let mut w = ZipWriter::new(f);
            w.start_file("../evil.txt", SimpleFileOptions::default())
                .unwrap();
            w.write_all(b"pwned").unwrap();
            w.finish().unwrap();
        }
        let slip_err = import_atelier_archive_into_root(&slip_zip, &dest_courses, true)
            .expect_err("zip-slip must be rejected");
        assert!(slip_err.contains("disallowed or unsafe entry path"));

        // 2. Unauthorized widget import inside .atelier archive
        let evil_widget_zip = temp.path.join("evil-widget.atelier");
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let req_bytes = fs::read(
            workspace_root
                .join("courses")
                .join("bayesian-ab-testing")
                .join("request.json"),
        )
        .unwrap();
        {
            let f = File::create(&evil_widget_zip).unwrap();
            let mut w = ZipWriter::new(f);
            w.start_file("request.json", SimpleFileOptions::default())
                .unwrap();
            w.write_all(&req_bytes).unwrap();
            w.start_file("widgets/EvilSim.tsx", SimpleFileOptions::default())
                .unwrap();
            w.write_all(br#"import { exec } from "child_process"; export const EvilSim = () => exec;"#)
                .unwrap();
            w.finish().unwrap();
        }
        let widget_err = import_atelier_archive_into_root(&evil_widget_zip, &dest_courses, true)
            .expect_err("unauthorized widget import must be rejected");
        assert!(widget_err.contains("Unauthorized import"));
        assert!(!dest_courses.join("bayesian-ab-testing").exists());
    }

    #[test]
    fn round_trips_multi_chapter_book_atelier_archive_and_blocks_evil_chapter_widgets() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let source_courses = workspace_root.join("courses");

        let temp = TempDir::new("book-roundtrip");
        let archive_file = temp.path.join("dsa-visual-mastery.atelier");
        let dest_courses = temp.path.join("appdata-courses");

        let export_report = export_atelier_archive_with_roots(
            "dsa-visual-mastery",
            &archive_file,
            &[source_courses.clone()],
        )
        .expect("export book .atelier archive should succeed");

        assert_eq!(export_report.slug, "dsa-visual-mastery");
        assert!(export_report.has_request);
        assert!(!export_report.has_manifest);
        assert!(export_report.has_book);
        assert_eq!(export_report.chapter_count, 2);
        assert_eq!(export_report.widget_count, 2);
        assert!(export_report.bytes_written > 0);

        let import_report =
            import_atelier_archive_into_root(&archive_file, &dest_courses, false)
                .expect("import book .atelier archive should succeed");
        assert_eq!(import_report.status, "imported");
        assert_eq!(import_report.slug, "dsa-visual-mastery");
        assert!(import_report.has_book);
        assert_eq!(import_report.chapter_count, 2);
        assert_eq!(import_report.widget_count, 2);
        assert!(dest_courses.join("dsa-visual-mastery/book.json").is_file());
        assert!(dest_courses
            .join("dsa-visual-mastery/chapters/ch-01-linear-invariants/manifest.json")
            .is_file());
        assert!(dest_courses
            .join("dsa-visual-mastery/chapters/ch-02-trees-tries-graphs/widgets/DijkstraFrontierSim.tsx")
            .is_file());

        // Reject unauthorized import in a chapter widget before extracting anything
        let evil_book_zip = temp.path.join("evil-book.atelier");
        let book_bytes = fs::read(source_courses.join("dsa-visual-mastery/book.json")).unwrap();
        {
            let f = File::create(&evil_book_zip).unwrap();
            let mut w = ZipWriter::new(f);
            w.start_file("book.json", SimpleFileOptions::default()).unwrap();
            w.write_all(&book_bytes).unwrap();
            w.start_file(
                "chapters/ch-01-linear-invariants/widgets/BadSim.tsx",
                SimpleFileOptions::default(),
            )
            .unwrap();
            w.write_all(br#"import fs from "node:fs"; export const BadSim = () => fs;"#)
                .unwrap();
            w.finish().unwrap();
        }
        let dest_clean = temp.path.join("clean-root");
        let err = import_atelier_archive_into_root(&evil_book_zip, &dest_clean, true)
            .expect_err("evil chapter widget must be rejected");
        assert!(err.contains("Unauthorized import"));
        assert!(!dest_clean.join("dsa-visual-mastery").exists());
    }
}
