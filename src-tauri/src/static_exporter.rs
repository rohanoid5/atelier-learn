use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::compiler::now_timestamp;
use crate::manifest_schema::{
    is_valid_book_entity_id, validate_blueprint_semantics, validate_chapter_semantics,
    validate_manifest_semantics, BookBlueprint, ChapterManifest, ChapterStatus, CitationSourceType,
    ConceptNode, CourseFormat, CourseGoal, CourseManifest, DesignStudioId, LearningModeId,
    LessonBlock, PriorKnowledge, ProvenanceCitation,
};
use crate::widget_compiler::compile_tsx_widget;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DeployPreset {
    GithubPages,
    Netlify,
    InternalWiki,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSiteOptions {
    pub course_slugs: Vec<String>,
    pub output_dir: PathBuf,
    pub site_title: String,
    #[serde(default)]
    pub default_studio: Option<DesignStudioId>,
    #[serde(default = "default_true")]
    pub sanitize_private_uris: bool,
    #[serde(default)]
    pub deploy_preset: Option<DeployPreset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedCourseSummary {
    pub slug: String,
    #[serde(default)]
    pub format: CourseFormat,
    pub title: String,
    pub goal: CourseGoal,
    pub prior_knowledge: PriorKnowledge,
    pub total_minutes: u32,
    pub budget_minutes: u32,
    pub days: u32,
    pub minutes_per_day: u32,
    pub node_count: usize,
    pub total_node_count: usize,
    pub preferred_studio: DesignStudioId,
    pub allow_dynamic_studio_switch: bool,
    pub mode_weights: HashMap<LearningModeId, f64>,
    pub compiled_at: String,
    pub widget_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compiled_chapter_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticCatalog {
    pub version: String,
    pub generated_at: String,
    pub site_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_studio: Option<DesignStudioId>,
    pub courses: Vec<ExportedCourseSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub output_dir: String,
    pub site_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_studio: Option<DesignStudioId>,
    pub courses_exported: usize,
    pub widgets_transpiled: usize,
    pub sanitized_uri_count: usize,
    pub duration_ms: u64,
    pub catalog_path: String,
    pub index_path: String,
    pub nojekyll_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deploy_preset: Option<DeployPreset>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deploy_guide_path: Option<String>,
    pub courses: Vec<ExportedCourseSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewServerInfo {
    pub url: String,
    pub port: u16,
    pub root_dir: String,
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

fn studio_id_str(studio: DesignStudioId) -> &'static str {
    match studio {
        DesignStudioId::Editorial => "editorial",
        DesignStudioId::Instrument => "instrument",
        DesignStudioId::Spatial => "spatial",
    }
}

fn escape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn is_private_uri(uri: &str) -> bool {
    let lower = uri.trim().to_ascii_lowercase();
    if lower.starts_with("file://")
        || lower.starts_with("slack://")
        || lower.starts_with("jira://")
    {
        return true;
    }

    let without_scheme = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
        .unwrap_or(&lower);
    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("");
    let host = authority
        .rsplit('@')
        .next()
        .unwrap_or(authority)
        .split(':')
        .next()
        .unwrap_or("");

    if host == "localhost"
        || host.starts_with("127.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.ends_with(".internal")
        || host.ends_with(".internal.example")
        || host.ends_with(".local")
        || host.ends_with(".corp")
        || host.ends_with(".lan")
        || host.ends_with(".intranet")
        || host.contains(".slack.com")
        || host == "slack.com"
        || host.ends_with(".atlassian.net")
        || host.starts_with("jira.")
        || host.starts_with("confluence.")
        || host.starts_with("wiki.")
    {
        return true;
    }

    // RFC 1918 172.16.0.0/12
    if let Some(rest) = host.strip_prefix("172.") {
        if let Some(second_octet) = rest.split('.').next().and_then(|s| s.parse::<u8>().ok()) {
            if (16..=31).contains(&second_octet) {
                return true;
            }
        }
    }

    false
}

fn sanitize_private_citations(citations: &mut [ProvenanceCitation]) -> usize {
    let mut scrubbed = 0usize;
    for citation in citations {
        let is_internal_source = matches!(
            citation.source_type,
            CitationSourceType::Slack
                | CitationSourceType::Jira
                | CitationSourceType::Confluence
                | CitationSourceType::GoogleDoc
        );
        let should_strip = citation
            .uri
            .as_deref()
            .map(|u| is_internal_source || is_private_uri(u))
            .unwrap_or(false);

        if should_strip {
            citation.uri = None;
            scrubbed += 1;
        }
    }
    scrubbed
}

/// Strips raw internal Slack/Jira/Confluence/GoogleDoc (and private-host) `uri`
/// fields from `citations` while preserving source titles, timestamps, status,
/// and `conflictNote` lessons verbatim.
pub fn sanitize_private_citation_uris(manifest: &mut CourseManifest) -> usize {
    sanitize_private_citations(&mut manifest.citations)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create directory {}: {e}", dst.display()))?;

    let entries = fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory {}: {e}", src.display()))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to inspect directory entry: {e}"))?;
        let src_path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to inspect file type for {}: {e}", src_path.display()))?;
        if file_type.is_symlink() {
            continue;
        }
        let dst_path = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else if file_type.is_file() {
            fs::copy(&src_path, &dst_path).map_err(|e| {
                format!(
                    "Failed to copy template asset {} -> {}: {e}",
                    src_path.display(),
                    dst_path.display()
                )
            })?;
        }
    }
    Ok(())
}

fn patch_exported_index_html(
    index_path: &Path,
    site_title: &str,
    default_studio: Option<DesignStudioId>,
) -> Result<(), String> {
    let mut html = fs::read_to_string(index_path)
        .map_err(|e| format!("Failed to read exported index.html: {e}"))?;

    let trimmed_title = site_title.trim();
    if !trimmed_title.is_empty() {
        if let (Some(start), Some(end)) = (html.find("<title>"), html.find("</title>")) {
            if start < end {
                let escaped = escape_html(trimmed_title);
                html.replace_range(start + "<title>".len()..end, &escaped);
            }
        }
    }

    if let Some(studio) = default_studio {
        let studio_attr = format!("data-design=\"{}\"", studio_id_str(studio));
        for existing in [
            "data-design=\"editorial\"",
            "data-design=\"instrument\"",
            "data-design=\"spatial\"",
        ] {
            if html.contains(existing) {
                html = html.replacen(existing, &studio_attr, 1);
                break;
            }
        }
    }

    fs::write(index_path, html).map_err(|e| format!("Failed to write patched index.html: {e}"))
}

fn resolve_confined_course_dir(course_roots: &[PathBuf], slug: &str) -> Result<PathBuf, String> {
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

        let entry_file = if candidate_dir.join("book.json").exists()
            || fs::symlink_metadata(candidate_dir.join("book.json")).is_ok()
        {
            Some(candidate_dir.join("book.json"))
        } else if candidate_dir.join("manifest.json").exists()
            || fs::symlink_metadata(candidate_dir.join("manifest.json")).is_ok()
        {
            Some(candidate_dir.join("manifest.json"))
        } else {
            None
        };

        let Some(entry_path) = entry_file else {
            continue;
        };

        let canonical_entry = fs::canonicalize(&entry_path)
            .map_err(|e| format!("Failed to canonicalize course file path: {e}"))?;
        if !canonical_entry.starts_with(&canonical_root) {
            return Err(format!(
                "Course \"{slug}\" manifest/book path escapes confined courses directory"
            ));
        }
        let canonical_dir = fs::canonicalize(&candidate_dir)
            .map_err(|e| format!("Failed to canonicalize course directory: {e}"))?;
        if !canonical_dir.starts_with(&canonical_root) {
            return Err(format!(
                "Course \"{slug}\" directory escapes confined courses directory"
            ));
        }
        return Ok(canonical_dir);
    }

    Err(format!(
        "Compiled course \"{slug}\" not found (missing manifest.json or book.json)"
    ))
}

fn transpile_widgets_in_dir(
    course_dir: &Path,
    widgets_dir: &Path,
    display_prefix: &str,
    nodes: &[ConceptNode],
) -> Result<Vec<(String, String)>, String> {
    let mut referenced_widgets = HashSet::new();
    for node in nodes {
        for block in &node.blocks {
            if let LessonBlock::InteractiveWidget {
                widget_component, ..
            } = block
            {
                referenced_widgets.insert(widget_component.clone());
            }
        }
    }

    let mut transpiled_widgets = Vec::<(String, String)>::new();
    let mut transpiled_names = HashSet::<String>::new();

    if widgets_dir.is_dir() {
        let mut widget_paths: Vec<PathBuf> = fs::read_dir(widgets_dir)
            .map_err(|e| format!("Failed to read {display_prefix}widgets directory: {e}"))?
            .filter_map(|res| res.ok().map(|e| e.path()))
            .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("tsx"))
            .collect();
        widget_paths.sort();

        for widget_path in widget_paths {
            let canonical_widget = fs::canonicalize(&widget_path).map_err(|e| {
                format!(
                    "Failed to canonicalize widget {}: {e}",
                    widget_path.display()
                )
            })?;
            if !canonical_widget.starts_with(course_dir) || !canonical_widget.is_file() {
                return Err(format!(
                    "Widget path escapes course directory ({display_prefix}): {}",
                    widget_path.display()
                ));
            }

            let stem = widget_path
                .file_stem()
                .and_then(|s| s.to_str())
                .ok_or_else(|| format!("Invalid widget filename: {}", widget_path.display()))?;
            if !is_valid_widget_ident(stem) {
                return Err(format!(
                    "Invalid widget identifier \"{stem}\" under {display_prefix}widgets"
                ));
            }

            let filename = format!("{stem}.tsx");
            let source_tsx = fs::read_to_string(&canonical_widget)
                .map_err(|e| format!("Failed to read {display_prefix}widgets/{filename}: {e}"))?;

            let compiled_js = compile_tsx_widget(&source_tsx, &filename).map_err(|diags| {
                format!(
                    "Widget transpilation failed for {display_prefix}widgets/{filename}:\n{}",
                    diags.join("\n")
                )
            })?;

            transpiled_names.insert(stem.to_string());
            transpiled_widgets.push((format!("{stem}.js"), compiled_js));
        }
    }

    let mut missing_widgets: Vec<String> = referenced_widgets
        .difference(&transpiled_names)
        .cloned()
        .collect();
    missing_widgets.sort();
    if !missing_widgets.is_empty() {
        return Err(format!(
            "{display_prefix} references missing widget file(s): {}",
            missing_widgets
                .iter()
                .map(|w| format!("widgets/{w}.tsx"))
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }

    Ok(transpiled_widgets)
}

/// Resolves the bundled `player-template` directory from candidate roots.
pub fn resolve_player_template_dir(candidates: &[PathBuf]) -> Result<PathBuf, String> {
    for candidate in candidates {
        if candidate.is_dir() && candidate.join("index.html").is_file() {
            return Ok(candidate.clone());
        }
    }
    Err(
        "Static player template (player-template/index.html) not found. Run `pnpm build:player-template` before exporting."
            .to_string(),
    )
}

/// Pure-Rust static website exporter (zero Node.js / Vite required at runtime).
///
/// 1. Copies `player-template/` into `options.output_dir` and stamps `<title>` & `data-design`.
/// 2. Validates, optionally sanitizes private citation URIs, and writes `courses/<slug>/manifest.json`.
/// 3. Transpiles every `widgets/*.tsx` into `courses/<slug>/widgets/<Name>.js` via `oxc`.
/// 4. Writes `courses/catalog.json` and `.nojekyll` for clean GitHub Pages / Netlify / S3 hosting.
pub fn export_static_site_with_roots(
    options: &ExportSiteOptions,
    player_template_dir: &Path,
    course_roots: &[PathBuf],
) -> Result<ExportReport, String> {
    let started = Instant::now();

    if options.course_slugs.is_empty() {
        return Err("Select at least one compiled course to export.".to_string());
    }
    if options.output_dir.as_os_str().is_empty() {
        return Err("Output directory path cannot be empty.".to_string());
    }
    if !player_template_dir.is_dir() || !player_template_dir.join("index.html").is_file() {
        return Err(format!(
            "Invalid player template directory at {} (missing index.html). Run `pnpm build:player-template`.",
            player_template_dir.display()
        ));
    }

    // Deduplicate course slugs while preserving user order.
    let mut unique_slugs = Vec::new();
    let mut seen_slugs = HashSet::new();
    for slug in &options.course_slugs {
        if !is_valid_slug(slug) {
            return Err(format!("Unsafe or invalid course slug: {slug}"));
        }
        if seen_slugs.insert(slug.clone()) {
            unique_slugs.push(slug.clone());
        }
    }

    // Phase 1: Validate every course manifest / book blueprint & transpile all widgets
    // in memory before mutating output_dir so partial/broken exports never land on disk.
    struct PreparedChapter {
        chapter_id: String,
        manifest_json: String,
        transpiled_widgets: Vec<(String, String)>,
    }

    enum PreparedPayload {
        Sprint {
            manifest_json: String,
            transpiled_widgets: Vec<(String, String)>,
        },
        Book {
            book_json: String,
            chapters: Vec<PreparedChapter>,
        },
    }

    struct PreparedCourse {
        slug: String,
        payload: PreparedPayload,
        summary: ExportedCourseSummary,
        sanitized_uris: usize,
    }

    let mut prepared_courses = Vec::with_capacity(unique_slugs.len());
    let mut total_sanitized_uris = 0usize;
    let mut total_widgets_transpiled = 0usize;

    for slug in &unique_slugs {
        let course_dir = resolve_confined_course_dir(course_roots, slug)?;
        let book_path = course_dir.join("book.json");
        let manifest_path = course_dir.join("manifest.json");

        if book_path.is_file() {
            if manifest_path.is_file() {
                return Err(format!(
                    "Course \"{slug}\" cannot contain both book.json and manifest.json"
                ));
            }
            let raw_book = fs::read_to_string(&book_path)
                .map_err(|e| format!("Failed to read courses/{slug}/book.json: {e}"))?;
            let mut book: BookBlueprint = serde_json::from_str(&raw_book).map_err(|e| {
                format!(
                    "Invalid book.json schema for \"{slug}\" at line {} col {}: {e}",
                    e.line(),
                    e.column()
                )
            })?;
            let blueprint_errors = validate_blueprint_semantics(&book, slug);
            if !blueprint_errors.is_empty() {
                return Err(format!(
                    "Book blueprint validation failed for \"{slug}\": {}",
                    blueprint_errors.join("; ")
                ));
            }

            let mut prepared_chapters = Vec::<PreparedChapter>::new();
            let mut book_widget_count = 0usize;
            let mut book_sanitized_uris = 0usize;
            let mut compiled_node_count = 0usize;
            let total_planned_lessons: usize = book
                .chapters
                .iter()
                .map(|c| c.lesson_outlines.len())
                .sum();

            for chapter in &mut book.chapters {
                if !is_valid_book_entity_id(&chapter.id) {
                    return Err(format!(
                        "Invalid chapter id \"{}\" in book \"{slug}\"",
                        chapter.id
                    ));
                }
                let chapter_dir = course_dir.join("chapters").join(&chapter.id);
                let chapter_manifest_path = chapter_dir.join("manifest.json");
                let has_chapter_manifest = match fs::symlink_metadata(&chapter_manifest_path) {
                    Ok(_) => true,
                    Err(err) if err.kind() == ErrorKind::NotFound => false,
                    Err(err) => {
                        return Err(format!(
                            "Failed to inspect courses/{slug}/chapters/{}/manifest.json: {err}",
                            chapter.id
                        ));
                    }
                };

                if !has_chapter_manifest {
                    if chapter.status == ChapterStatus::Ready {
                        return Err(format!(
                            "Book \"{slug}\" chapter \"{}\" is marked ready but chapters/{}/manifest.json is missing",
                            chapter.id, chapter.id
                        ));
                    }
                    chapter.status = ChapterStatus::Planned;
                    continue;
                }

                let canonical_chapter_manifest =
                    fs::canonicalize(&chapter_manifest_path).map_err(|e| {
                        format!(
                            "Failed to canonicalize courses/{slug}/chapters/{}/manifest.json: {e}",
                            chapter.id
                        )
                    })?;
                if !canonical_chapter_manifest.starts_with(&course_dir)
                    || !canonical_chapter_manifest.is_file()
                {
                    return Err(format!(
                        "Chapter manifest escapes course directory for \"{slug}\" chapter \"{}\"",
                        chapter.id
                    ));
                }

                let raw_ch = fs::read_to_string(&canonical_chapter_manifest).map_err(|e| {
                    format!(
                        "Failed to read courses/{slug}/chapters/{}/manifest.json: {e}",
                        chapter.id
                    )
                })?;
                let mut ch_manifest: ChapterManifest =
                    serde_json::from_str(&raw_ch).map_err(|e| {
                        format!(
                            "Invalid chapter manifest for \"{slug}\" chapter \"{}\" at line {} col {}: {e}",
                            chapter.id,
                            e.line(),
                            e.column()
                        )
                    })?;

                let ch_errors = validate_chapter_semantics(&ch_manifest, slug, chapter);
                if !ch_errors.is_empty() {
                    if chapter.status == ChapterStatus::Ready {
                        return Err(format!(
                            "Chapter validation failed for \"{slug}\" chapter \"{}\": {}",
                            chapter.id,
                            ch_errors.join("; ")
                        ));
                    }
                    // Stale manifest after a syllabus edit: keep chapter as planned and skip bundling it.
                    chapter.status = ChapterStatus::Planned;
                    continue;
                }

                if options.sanitize_private_uris {
                    book_sanitized_uris += sanitize_private_citations(&mut ch_manifest.citations);
                }

                let prefix = format!("courses/{slug}/chapters/{}/", chapter.id);
                let transpiled_widgets = transpile_widgets_in_dir(
                    &course_dir,
                    &chapter_dir.join("widgets"),
                    &prefix,
                    &ch_manifest.nodes,
                )?;
                book_widget_count += transpiled_widgets.len();
                compiled_node_count += ch_manifest
                    .nodes
                    .iter()
                    .filter(|n| !n.pruned_by_time_budget)
                    .count();

                let ch_manifest_json = serde_json::to_string_pretty(&ch_manifest).map_err(|e| {
                    format!(
                        "Failed to serialize chapter manifest for \"{slug}\" chapter \"{}\": {e}",
                        chapter.id
                    )
                })?;

                chapter.status = ChapterStatus::Ready;
                prepared_chapters.push(PreparedChapter {
                    chapter_id: chapter.id.clone(),
                    manifest_json: format!("{ch_manifest_json}\n"),
                    transpiled_widgets,
                });
            }

            total_sanitized_uris += book_sanitized_uris;
            total_widgets_transpiled += book_widget_count;

            let total_minutes = book
                .chapters
                .iter()
                .map(|c| c.estimated_minutes)
                .chain(book.projects.iter().map(|p| p.estimated_minutes))
                .fold(0u32, u32::saturating_add);
            let budget_minutes = book
                .request
                .time_budget
                .days
                .saturating_mul(book.request.time_budget.minutes_per_day);
            let chapter_count = book.chapters.len();
            let compiled_chapter_count = prepared_chapters.len();
            let project_count = book.projects.len();

            let summary = ExportedCourseSummary {
                slug: slug.clone(),
                format: CourseFormat::Book,
                title: book.request.topic.clone(),
                goal: book.request.goal,
                prior_knowledge: book.request.prior_knowledge,
                total_minutes,
                budget_minutes,
                days: book.request.time_budget.days,
                minutes_per_day: book.request.time_budget.minutes_per_day,
                node_count: if compiled_node_count > 0 {
                    compiled_node_count
                } else {
                    total_planned_lessons
                },
                total_node_count: total_planned_lessons,
                preferred_studio: book.request.preferred_studio,
                allow_dynamic_studio_switch: book.request.allow_dynamic_studio_switch,
                mode_weights: book.request.mode_weights.clone(),
                compiled_at: book.compiled_at.clone(),
                widget_count: book_widget_count,
                chapter_count: Some(chapter_count),
                compiled_chapter_count: Some(compiled_chapter_count),
                project_count: Some(project_count),
            };

            let book_json = serde_json::to_string_pretty(&book)
                .map_err(|e| format!("Failed to serialize book.json for \"{slug}\": {e}"))?;

            prepared_courses.push(PreparedCourse {
                slug: slug.clone(),
                payload: PreparedPayload::Book {
                    book_json: format!("{book_json}\n"),
                    chapters: prepared_chapters,
                },
                summary,
                sanitized_uris: book_sanitized_uris,
            });
            continue;
        }

        let raw_manifest = fs::read_to_string(&manifest_path)
            .map_err(|e| format!("Failed to read courses/{slug}/manifest.json: {e}"))?;
        let mut manifest: CourseManifest = serde_json::from_str(&raw_manifest).map_err(|e| {
            format!(
                "Invalid manifest schema for \"{slug}\" at line {} col {}: {e}",
                e.line(),
                e.column()
            )
        })?;

        let semantic_errors = validate_manifest_semantics(&manifest, slug);
        if !semantic_errors.is_empty() {
            return Err(format!(
                "Manifest validation failed for \"{slug}\": {}",
                semantic_errors.join("; ")
            ));
        }

        let sanitized_uris = if options.sanitize_private_uris {
            sanitize_private_citation_uris(&mut manifest)
        } else {
            0
        };
        total_sanitized_uris += sanitized_uris;

        let prefix = format!("courses/{slug}/");
        let transpiled_widgets = transpile_widgets_in_dir(
            &course_dir,
            &course_dir.join("widgets"),
            &prefix,
            &manifest.nodes,
        )?;

        let active_nodes: Vec<_> = manifest
            .nodes
            .iter()
            .filter(|n| !n.pruned_by_time_budget)
            .collect();
        let active_minutes: u32 = active_nodes
            .iter()
            .map(|n| n.estimated_minutes)
            .sum::<u32>()
            .saturating_add(manifest.capstone.estimated_minutes);
        let budget_minutes = manifest
            .request
            .time_budget
            .days
            .saturating_mul(manifest.request.time_budget.minutes_per_day);

        let widget_count = transpiled_widgets.len();
        total_widgets_transpiled += widget_count;

        let summary = ExportedCourseSummary {
            slug: slug.clone(),
            format: CourseFormat::Sprint,
            title: manifest.request.topic.clone(),
            goal: manifest.request.goal,
            prior_knowledge: manifest.request.prior_knowledge,
            total_minutes: active_minutes,
            budget_minutes,
            days: manifest.request.time_budget.days,
            minutes_per_day: manifest.request.time_budget.minutes_per_day,
            node_count: active_nodes.len(),
            total_node_count: manifest.nodes.len(),
            preferred_studio: manifest.request.preferred_studio,
            allow_dynamic_studio_switch: manifest.request.allow_dynamic_studio_switch,
            mode_weights: manifest.request.mode_weights.clone(),
            compiled_at: manifest.compiled_at.clone(),
            widget_count,
            chapter_count: None,
            compiled_chapter_count: None,
            project_count: None,
        };

        let manifest_json = serde_json::to_string_pretty(&manifest)
            .map_err(|e| format!("Failed to serialize manifest for \"{slug}\": {e}"))?;

        prepared_courses.push(PreparedCourse {
            slug: slug.clone(),
            payload: PreparedPayload::Sprint {
                manifest_json: format!("{manifest_json}\n"),
                transpiled_widgets,
            },
            summary,
            sanitized_uris,
        });
    }

    // Phase 2: Prepare output_dir and copy player-template.
    fs::create_dir_all(&options.output_dir).map_err(|e| {
        format!(
            "Failed to create output directory {}: {e}",
            options.output_dir.display()
        )
    })?;

    let canonical_template = fs::canonicalize(player_template_dir)
        .map_err(|e| format!("Failed to canonicalize player-template path: {e}"))?;
    let canonical_output = fs::canonicalize(&options.output_dir)
        .map_err(|e| format!("Failed to canonicalize output directory: {e}"))?;
    if canonical_output == canonical_template || canonical_output.starts_with(&canonical_template) {
        return Err(
            "Output directory cannot be inside the bundled player-template directory.".to_string(),
        );
    }

    copy_dir_recursive(&canonical_template, &canonical_output)?;

    let effective_site_title = if options.site_title.trim().is_empty() {
        if prepared_courses.len() == 1 {
            prepared_courses[0].summary.title.clone()
        } else {
            "Atelier Learn Academy".to_string()
        }
    } else {
        options.site_title.trim().to_string()
    };

    let effective_default_studio = options.default_studio.or_else(|| {
        if prepared_courses.len() == 1 {
            Some(prepared_courses[0].summary.preferred_studio)
        } else {
            None
        }
    });

    let index_path = canonical_output.join("index.html");
    patch_exported_index_html(&index_path, &effective_site_title, effective_default_studio)?;

    // Clean any stale exported courses folder inside output_dir so removed courses do not linger.
    let exported_courses_root = canonical_output.join("courses");
    if exported_courses_root.exists() {
        fs::remove_dir_all(&exported_courses_root)
            .map_err(|e| format!("Failed to refresh output courses directory: {e}"))?;
    }
    fs::create_dir_all(&exported_courses_root)
        .map_err(|e| format!("Failed to create output courses directory: {e}"))?;

    // Phase 3: Write sanitized manifests/books and transpiled ESM widget modules.
    let mut summaries = Vec::with_capacity(prepared_courses.len());
    for prepared in prepared_courses {
        let _ = prepared.sanitized_uris;
        let out_course_dir = exported_courses_root.join(&prepared.slug);
        fs::create_dir_all(&out_course_dir)
            .map_err(|e| format!("Failed to create courses/{}: {e}", prepared.slug))?;

        match prepared.payload {
            PreparedPayload::Sprint {
                manifest_json,
                transpiled_widgets,
            } => {
                fs::write(out_course_dir.join("manifest.json"), &manifest_json).map_err(|e| {
                    format!("Failed to write courses/{}/manifest.json: {e}", prepared.slug)
                })?;

                if !transpiled_widgets.is_empty() {
                    let out_widgets_dir = out_course_dir.join("widgets");
                    fs::create_dir_all(&out_widgets_dir).map_err(|e| {
                        format!("Failed to create courses/{}/widgets: {e}", prepared.slug)
                    })?;
                    for (js_name, js_code) in transpiled_widgets {
                        fs::write(out_widgets_dir.join(&js_name), js_code).map_err(|e| {
                            format!(
                                "Failed to write courses/{}/widgets/{js_name}: {e}",
                                prepared.slug
                            )
                        })?;
                    }
                }
            }
            PreparedPayload::Book {
                book_json,
                chapters,
            } => {
                fs::write(out_course_dir.join("book.json"), &book_json).map_err(|e| {
                    format!("Failed to write courses/{}/book.json: {e}", prepared.slug)
                })?;

                for chapter in chapters {
                    let out_chapter_dir = out_course_dir
                        .join("chapters")
                        .join(&chapter.chapter_id);
                    fs::create_dir_all(&out_chapter_dir).map_err(|e| {
                        format!(
                            "Failed to create courses/{}/chapters/{}: {e}",
                            prepared.slug, chapter.chapter_id
                        )
                    })?;
                    fs::write(out_chapter_dir.join("manifest.json"), &chapter.manifest_json)
                        .map_err(|e| {
                            format!(
                                "Failed to write courses/{}/chapters/{}/manifest.json: {e}",
                                prepared.slug, chapter.chapter_id
                            )
                        })?;

                    if !chapter.transpiled_widgets.is_empty() {
                        let out_widgets_dir = out_chapter_dir.join("widgets");
                        fs::create_dir_all(&out_widgets_dir).map_err(|e| {
                            format!(
                                "Failed to create courses/{}/chapters/{}/widgets: {e}",
                                prepared.slug, chapter.chapter_id
                            )
                        })?;
                        for (js_name, js_code) in chapter.transpiled_widgets {
                            fs::write(out_widgets_dir.join(&js_name), js_code).map_err(|e| {
                                format!(
                                    "Failed to write courses/{}/chapters/{}/widgets/{js_name}: {e}",
                                    prepared.slug, chapter.chapter_id
                                )
                            })?;
                        }
                    }
                }
            }
        }

        summaries.push(prepared.summary);
    }

    // Phase 4: Write courses/catalog.json and .nojekyll.
    let catalog = StaticCatalog {
        version: "1.0".to_string(),
        generated_at: now_timestamp(),
        site_title: effective_site_title.clone(),
        default_studio: effective_default_studio,
        courses: summaries.clone(),
    };
    let catalog_path = exported_courses_root.join("catalog.json");
    let catalog_json = serde_json::to_string_pretty(&catalog)
        .map_err(|e| format!("Failed to serialize catalog.json: {e}"))?;
    fs::write(&catalog_path, format!("{catalog_json}\n"))
        .map_err(|e| format!("Failed to write courses/catalog.json: {e}"))?;

    let nojekyll_path = canonical_output.join(".nojekyll");
    fs::write(&nojekyll_path, b"")
        .map_err(|e| format!("Failed to write .nojekyll: {e}"))?;

    let effective_preset = options.deploy_preset.unwrap_or(DeployPreset::GithubPages);
    let deploy_guide_path = canonical_output.join("DEPLOY.md");
    let guide_markdown = match effective_preset {
        DeployPreset::GithubPages => format!(
            "# Deploy \"{effective_site_title}\" to GitHub Pages\n\n\
1. Push this folder to your repository's `gh-pages` branch (or `/docs` folder).\n\
2. In GitHub **Settings -> Pages**, choose **Deploy from a branch**.\n\
3. `.nojekyll` is already included so bundled ESM assets load without Jekyll stripping.\n"
        ),
        DeployPreset::Netlify => {
            fs::write(canonical_output.join("_redirects"), "/* /index.html 200\n")
                .map_err(|e| format!("Failed to write Netlify _redirects: {e}"))?;
            fs::write(
                canonical_output.join("_headers"),
                "/courses/*.json\n  Cache-Control: no-store\n\n/courses/*/*.json\n  Cache-Control: no-store\n\n/courses/*/chapters/*/*.json\n  Cache-Control: no-store\n",
            )
            .map_err(|e| format!("Failed to write Netlify _headers: {e}"))?;
            format!(
                "# Deploy \"{effective_site_title}\" to Netlify\n\n\
1. Drag and drop this folder into Netlify Drop, or run `netlify deploy --prod --dir=.`.\n\
2. `_redirects` and `_headers` are pre-generated for hash-routed courses and fresh manifests.\n"
            )
        }
        DeployPreset::InternalWiki => format!(
            "# Host \"{effective_site_title}\" on Internal Wiki / S3 / Nginx\n\n\
1. Upload this static bundle to any internal static bucket (S3, GCS, Azure Static Storage) or Nginx root.\n\
2. Because Atelier uses relative `./` ESM imports and hash routing (`/#/course/<slug>`), it works cleanly under any subpath (e.g. `https://wiki.internal/onboarding/atelier/`).\n\
3. Learners can export/import their local progress JSON directly from the Academy header.\n"
        ),
    };
    fs::write(&deploy_guide_path, guide_markdown)
        .map_err(|e| format!("Failed to write DEPLOY.md: {e}"))?;

    let duration_ms = started.elapsed().as_millis().min(u64::MAX as u128) as u64;

    Ok(ExportReport {
        output_dir: canonical_output.to_string_lossy().into_owned(),
        site_title: effective_site_title,
        default_studio: effective_default_studio,
        courses_exported: summaries.len(),
        widgets_transpiled: total_widgets_transpiled,
        sanitized_uri_count: total_sanitized_uris,
        duration_ms,
        catalog_path: catalog_path.to_string_lossy().into_owned(),
        index_path: index_path.to_string_lossy().into_owned(),
        nojekyll_path: nojekyll_path.to_string_lossy().into_owned(),
        deploy_preset: Some(effective_preset),
        deploy_guide_path: Some(deploy_guide_path.to_string_lossy().into_owned()),
        courses: summaries,
    })
}

// ---------------------------------------------------------------------------
// Temporary Pure-Rust Localhost Static HTTP Preview Server
// ---------------------------------------------------------------------------

struct RunningPreviewServer {
    info: PreviewServerInfo,
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct StaticPreviewServerState {
    inner: Mutex<Option<RunningPreviewServer>>,
}

impl Drop for StaticPreviewServerState {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

impl StaticPreviewServerState {
    pub fn start(&self, root_dir: PathBuf) -> Result<PreviewServerInfo, String> {
        let canonical_root = fs::canonicalize(&root_dir)
            .map_err(|e| format!("Preview directory does not exist ({}): {e}", root_dir.display()))?;
        if !canonical_root.is_dir() || !canonical_root.join("index.html").is_file() {
            return Err(format!(
                "Preview directory {} does not contain an exported index.html.",
                canonical_root.display()
            ));
        }

        // Stop any existing preview server cleanly before binding a new one.
        let _ = self.stop();

        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| format!("Failed to bind local preview server: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read bound preview port: {e}"))?
            .port();

        let info = PreviewServerInfo {
            url: format!("http://127.0.0.1:{port}/"),
            port,
            root_dir: canonical_root.to_string_lossy().into_owned(),
        };

        let shutdown = Arc::new(AtomicBool::new(false));
        let shutdown_thread = Arc::clone(&shutdown);
        let serve_root = canonical_root;

        let handle = thread::spawn(move || {
            for stream in listener.incoming() {
                if shutdown_thread.load(Ordering::Acquire) {
                    break;
                }
                if let Ok(stream) = stream {
                    let root_clone = serve_root.clone();
                    thread::spawn(move || {
                        handle_http_connection(stream, &root_clone);
                    });
                }
            }
        });

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Preview server state lock poisoned".to_string())?;
        *guard = Some(RunningPreviewServer {
            info: info.clone(),
            shutdown,
            handle: Some(handle),
        });

        Ok(info)
    }

    pub fn stop(&self) -> Result<bool, String> {
        let existing = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Preview server state lock poisoned".to_string())?;
            guard.take()
        };

        let Some(mut running) = existing else {
            return Ok(false);
        };

        running.shutdown.store(true, Ordering::Release);
        // Poke the blocking accept loop on 127.0.0.1:<port> so the thread exits immediately.
        let _ = TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], running.info.port)),
            Duration::from_millis(250),
        );
        if let Some(handle) = running.handle.take() {
            let _ = handle.join();
        }
        Ok(true)
    }

    pub fn current(&self) -> Option<PreviewServerInfo> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|r| r.info.clone()))
    }
}

/// Opens the currently running localhost preview server URL in the user's default browser.
/// Strictly limited to the active `http://127.0.0.1:<port>/` address managed by Rust.
pub fn open_preview_in_system_browser(url: &str) -> Result<(), String> {
    if !url.starts_with("http://127.0.0.1:") {
        return Err("Refusing to open non-localhost preview URL.".to_string());
    }

    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", "", url]);
        c
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };

    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to launch system browser for {url}: {e}"))
}

fn content_type_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("txt") | Some("md") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !head_only && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn resolve_static_request_path(canonical_root: &Path, raw_target: &str) -> Result<Option<PathBuf>, ()> {
    let path_part = raw_target.split(['?', '#']).next().unwrap_or("/");
    let lower = path_part.to_ascii_lowercase();
    if path_part.contains("..")
        || path_part.contains('\\')
        || path_part.contains('\0')
        || lower.contains("%2e")
        || lower.contains("%2f")
        || lower.contains("%5c")
    {
        return Err(());
    }

    let relative = path_part.trim_start_matches('/');
    let rel_path = if relative.is_empty() {
        Path::new("index.html")
    } else {
        Path::new(relative)
    };

    let candidate = canonical_root.join(rel_path);
    let candidate = if candidate.is_dir() {
        candidate.join("index.html")
    } else {
        candidate
    };

    if !candidate.exists() {
        return Ok(None);
    }
    let canonical_file = fs::canonicalize(&candidate).map_err(|_| ())?;
    if !canonical_file.starts_with(canonical_root) || !canonical_file.is_file() {
        return Err(());
    }
    Ok(Some(canonical_file))
}

fn handle_http_connection(mut stream: TcpStream, canonical_root: &Path) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let mut request_line = String::new();
    {
        let mut reader = BufReader::new(&stream);
        if reader.read_line(&mut request_line).is_err() || request_line.trim().is_empty() {
            return;
        }
        // Drain headers up to empty line.
        let mut line = String::new();
        for _ in 0..64 {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) if line == "\r\n" || line == "\n" => break,
                Ok(_) => {}
            }
        }
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");

    let head_only = match method {
        "GET" => false,
        "HEAD" => true,
        _ => {
            write_http_response(
                &mut stream,
                "405 Method Not Allowed",
                "text/plain; charset=utf-8",
                b"Method Not Allowed",
                false,
            );
            return;
        }
    };

    match resolve_static_request_path(canonical_root, target) {
        Err(()) => {
            write_http_response(
                &mut stream,
                "403 Forbidden",
                "text/plain; charset=utf-8",
                b"Forbidden",
                head_only,
            );
        }
        Ok(None) => {
            write_http_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                b"Not Found",
                head_only,
            );
        }
        Ok(Some(file_path)) => {
            let mut buf = Vec::new();
            match fs::File::open(&file_path).and_then(|mut f| f.read_to_end(&mut buf)) {
                Ok(_) => {
                    write_http_response(
                        &mut stream,
                        "200 OK",
                        content_type_for_path(&file_path),
                        &buf,
                        head_only,
                    );
                }
                Err(_) => {
                    write_http_response(
                        &mut stream,
                        "500 Internal Server Error",
                        "text/plain; charset=utf-8",
                        b"Failed to read static asset",
                        head_only,
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;

    static EXPORT_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let id = EXPORT_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "atelier-static-export-{prefix}-{}-{id}",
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

    fn create_mock_template(dir: &Path) {
        fs::create_dir_all(dir.join("assets")).unwrap();
        fs::write(
            dir.join("index.html"),
            r#"<!doctype html><html lang="en" data-design="editorial" data-mode="light"><head><title>Atelier Learn — Interactive Runtime Player</title></head><body><div id="root"></div></body></html>"#,
        )
        .unwrap();
        fs::write(
            dir.join("assets").join("vendor-react.esm.js"),
            "export default {};",
        )
        .unwrap();
    }

    #[test]
    fn exports_multi_course_academy_sanitizing_private_uris_and_transpiling_widgets() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let courses_root = workspace_root.join("courses");

        let temp = TempDir::new("academy");
        let template_dir = temp.path.join("template");
        let output_dir = temp.path.join("dist-site");
        create_mock_template(&template_dir);

        let report = export_static_site_with_roots(
            &ExportSiteOptions {
                course_slugs: vec![
                    "distributed-rate-limiting".to_string(),
                    "bayesian-ab-testing".to_string(),
                ],
                output_dir: output_dir.clone(),
                site_title: "Platform Reliability Academy".to_string(),
                default_studio: Some(DesignStudioId::Instrument),
                sanitize_private_uris: true,
                deploy_preset: Some(DeployPreset::Netlify),
            },
            &template_dir,
            &[courses_root],
        )
        .expect("static export should succeed");

        assert_eq!(report.courses_exported, 2);
        assert!(report.widgets_transpiled >= 2);
        assert!(
            report.sanitized_uri_count >= 2,
            "expected Slack + Confluence internal URIs to be sanitized, got {}",
            report.sanitized_uri_count
        );

        // .nojekyll, Netlify _redirects/_headers, DEPLOY.md & patched index.html exist
        assert!(output_dir.join(".nojekyll").is_file());
        assert!(output_dir.join("_redirects").is_file());
        assert!(output_dir.join("_headers").is_file());
        assert!(output_dir.join("DEPLOY.md").is_file());
        assert_eq!(report.deploy_preset, Some(DeployPreset::Netlify));
        let index_html = fs::read_to_string(output_dir.join("index.html")).unwrap();
        assert!(index_html.contains("<title>Platform Reliability Academy</title>"));
        assert!(index_html.contains(r#"data-design="instrument""#));
        assert!(output_dir
            .join("assets")
            .join("vendor-react.esm.js")
            .is_file());

        // catalog.json indexes both courses cleanly
        let catalog: StaticCatalog = serde_json::from_str(
            &fs::read_to_string(output_dir.join("courses").join("catalog.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(catalog.version, "1.0");
        assert_eq!(catalog.site_title, "Platform Reliability Academy");
        assert_eq!(catalog.default_studio, Some(DesignStudioId::Instrument));
        assert_eq!(catalog.courses.len(), 2);
        assert_eq!(catalog.courses[0].slug, "distributed-rate-limiting");
        assert!(catalog.courses[0].total_minutes > 0);
        assert!(catalog.courses[0].node_count > 0);
        assert_eq!(catalog.courses[0].preferred_studio, DesignStudioId::Instrument);
        assert!(!catalog.courses[0].mode_weights.is_empty());

        // Verify Slack/Confluence internal URIs were stripped while preserving titles, timestamps & conflictNote
        let exported_rl: CourseManifest = serde_json::from_str(
            &fs::read_to_string(
                output_dir
                    .join("courses")
                    .join("distributed-rate-limiting")
                    .join("manifest.json"),
            )
            .unwrap(),
        )
        .unwrap();

        let slack_cit = exported_rl
            .citations
            .iter()
            .find(|c| c.id == "cit-slack-inc-402")
            .expect("slack citation preserved");
        assert!(slack_cit.uri.is_none(), "internal Slack URI must be stripped");
        assert!(slack_cit.title.contains("#inc-402"));
        assert!(!slack_cit.timestamp.is_empty());
        assert!(slack_cit
            .conflict_note
            .as_deref()
            .unwrap_or("")
            .contains("overrides"));

        let conf_cit = exported_rl
            .citations
            .iter()
            .find(|c| c.id == "cit-conf-gateway-2024")
            .expect("confluence citation preserved");
        assert!(
            conf_cit.uri.is_none(),
            "internal Confluence URI must be stripped"
        );

        let redis_web_cit = exported_rl
            .citations
            .iter()
            .find(|c| c.id == "cit-redis-ratelimit-2026")
            .expect("public web citation preserved");
        assert!(
            redis_web_cit.uri.is_some(),
            "public web documentation URI should remain intact"
        );

        // Verify TSX widgets were transpiled to ES2022 JS via oxc
        let widget_js = fs::read_to_string(
            output_dir
                .join("courses")
                .join("distributed-rate-limiting")
                .join("widgets")
                .join("TokenBucketVsSlidingLogSim.js"),
        )
        .unwrap();
        assert!(widget_js.contains("react/jsx-runtime"));
        assert!(widget_js.contains("@atelier/ui-primitives"));
        assert!(!widget_js.contains("<SimulationFrame"));
    }

    #[test]
    fn preserves_private_uris_when_sanitize_is_disabled() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let courses_root = workspace_root.join("courses");

        let temp = TempDir::new("unsanitized");
        let template_dir = temp.path.join("template");
        let output_dir = temp.path.join("dist-site");
        create_mock_template(&template_dir);

        let report = export_static_site_with_roots(
            &ExportSiteOptions {
                course_slugs: vec!["distributed-rate-limiting".to_string()],
                output_dir: output_dir.clone(),
                site_title: "Internal Runbook".to_string(),
                default_studio: None,
                sanitize_private_uris: false,
                deploy_preset: Some(DeployPreset::InternalWiki),
            },
            &template_dir,
            &[courses_root],
        )
        .expect("unsanitized export should succeed");

        assert_eq!(report.sanitized_uri_count, 0);
        let exported_rl: CourseManifest = serde_json::from_str(
            &fs::read_to_string(
                output_dir
                    .join("courses")
                    .join("distributed-rate-limiting")
                    .join("manifest.json"),
            )
            .unwrap(),
        )
        .unwrap();
        let slack_cit = exported_rl
            .citations
            .iter()
            .find(|c| c.id == "cit-slack-inc-402")
            .unwrap();
        assert!(slack_cit.uri.is_some());
    }

    #[test]
    fn fails_export_cleanly_when_widget_has_transpilation_error() {
        let temp = TempDir::new("broken-widget");
        let template_dir = temp.path.join("template");
        let courses_root = temp.path.join("courses");
        let output_dir = temp.path.join("dist-site");
        create_mock_template(&template_dir);

        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let seed_manifest = fs::read_to_string(
            workspace_root
                .join("courses")
                .join("bayesian-ab-testing")
                .join("manifest.json"),
        )
        .unwrap();
        let course_dir = courses_root.join("bayesian-ab-testing");
        fs::create_dir_all(course_dir.join("widgets")).unwrap();
        fs::write(course_dir.join("manifest.json"), seed_manifest).unwrap();
        fs::write(
            course_dir.join("widgets").join("BetaPosteriorExplorer.tsx"),
            r#"import fs from "node:fs"; export const BetaPosteriorExplorer = () => fs;"#,
        )
        .unwrap();

        let err = export_static_site_with_roots(
            &ExportSiteOptions {
                course_slugs: vec!["bayesian-ab-testing".to_string()],
                output_dir: output_dir.clone(),
                site_title: "Broken".to_string(),
                default_studio: None,
                sanitize_private_uris: true,
                deploy_preset: None,
            },
            &template_dir,
            &[courses_root],
        )
        .expect_err("broken widget must abort static export");

        assert!(err.contains("Unauthorized import"));
        assert!(!output_dir.join("courses").join("catalog.json").exists());
    }

    #[test]
    fn serves_exported_site_over_localhost_preview_server_and_blocks_traversal() {
        let temp = TempDir::new("preview-srv");
        let site_dir = temp.path.join("site");
        create_mock_template(&site_dir);
        fs::create_dir_all(site_dir.join("courses")).unwrap();
        fs::write(
            site_dir.join("courses").join("catalog.json"),
            r#"{"version":"1.0","courses":[]}"#,
        )
        .unwrap();

        let server = StaticPreviewServerState::default();
        let info = server.start(site_dir).expect("preview server should start");
        assert!(info.port > 0);
        assert_eq!(info.url, format!("http://127.0.0.1:{}/", info.port));

        let send_get = |path: &str| -> String {
            let mut stream = TcpStream::connect(("127.0.0.1", info.port)).unwrap();
            write!(
                stream,
                "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
                info.port
            )
            .unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            resp
        };

        let root_resp = send_get("/");
        assert!(root_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(root_resp.contains("text/html"));
        assert!(root_resp.contains("<div id=\"root\"></div>"));

        let catalog_resp = send_get("/courses/catalog.json");
        assert!(catalog_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(catalog_resp.contains("application/json"));

        let js_resp = send_get("/assets/vendor-react.esm.js");
        assert!(js_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(js_resp.contains("text/javascript"));

        let traversal_resp = send_get("/../../etc/passwd");
        assert!(traversal_resp.starts_with("HTTP/1.1 403 Forbidden"));

        assert!(server.stop().unwrap());
        assert!(server.current().is_none());
    }

    #[test]
    fn exports_multi_chapter_books_alongside_sprints_with_chapter_widgets_and_sanitization() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let courses_root = workspace_root.join("courses");

        let temp = TempDir::new("book-export");
        let template_dir = temp.path.join("template");
        let staged_courses = temp.path.join("courses");
        let output_dir = temp.path.join("dist-site");
        create_mock_template(&template_dir);

        // Copy production-llm-rag into a temp root and inject a private Slack URI to verify chapter citation sanitization.
        copy_dir_recursive(
            &courses_root.join("production-llm-rag"),
            &staged_courses.join("production-llm-rag"),
        )
        .unwrap();
        let ch1_manifest_path = staged_courses
            .join("production-llm-rag")
            .join("chapters")
            .join("ch-01-chunking-and-lexical")
            .join("manifest.json");
        let mut ch1_manifest: ChapterManifest =
            serde_json::from_str(&fs::read_to_string(&ch1_manifest_path).unwrap()).unwrap();
        let slack_cit = ch1_manifest
            .citations
            .iter_mut()
            .find(|c| c.id == "cit-inc-609-chunk-override")
            .expect("slack citation exists");
        slack_cit.uri = Some("https://acme.slack.com/archives/C09/p1700000".to_string());
        fs::write(
            &ch1_manifest_path,
            serde_json::to_string_pretty(&ch1_manifest).unwrap(),
        )
        .unwrap();

        let report = export_static_site_with_roots(
            &ExportSiteOptions {
                course_slugs: vec![
                    "production-llm-rag".to_string(),
                    "dsa-visual-mastery".to_string(),
                    "bayesian-ab-testing".to_string(),
                ],
                output_dir: output_dir.clone(),
                site_title: "Atelier Engineering Academy".to_string(),
                default_studio: None,
                sanitize_private_uris: true,
                deploy_preset: Some(DeployPreset::GithubPages),
            },
            &template_dir,
            &[staged_courses, courses_root],
        )
        .expect("mixed book + sprint export should succeed");

        assert_eq!(report.courses_exported, 3);
        assert!(report.widgets_transpiled >= 5);
        assert!(report.sanitized_uri_count >= 1);

        let catalog: StaticCatalog = serde_json::from_str(
            &fs::read_to_string(output_dir.join("courses").join("catalog.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(catalog.courses.len(), 3);

        let rag = &catalog.courses[0];
        assert_eq!(rag.slug, "production-llm-rag");
        assert_eq!(rag.format, CourseFormat::Book);
        assert_eq!(rag.chapter_count, Some(4));
        assert_eq!(rag.compiled_chapter_count, Some(2));
        assert_eq!(rag.project_count, Some(2));
        assert_eq!(rag.widget_count, 2);

        let dsa = &catalog.courses[1];
        assert_eq!(dsa.slug, "dsa-visual-mastery");
        assert_eq!(dsa.format, CourseFormat::Book);
        assert_eq!(dsa.chapter_count, Some(4));
        assert_eq!(dsa.compiled_chapter_count, Some(2));
        assert_eq!(dsa.project_count, Some(2));

        let bayes = &catalog.courses[2];
        assert_eq!(bayes.format, CourseFormat::Sprint);
        assert_eq!(bayes.chapter_count, None);

        // Verify book.json, compiled chapter manifests, and transpiled chapter widgets exist
        assert!(output_dir.join("courses/production-llm-rag/book.json").is_file());
        assert!(output_dir
            .join("courses/production-llm-rag/chapters/ch-01-chunking-and-lexical/manifest.json")
            .is_file());
        assert!(output_dir
            .join("courses/production-llm-rag/chapters/ch-02-hybrid-retrieval-and-eval/widgets/HybridRrfFusionSim.js")
            .is_file());
        assert!(output_dir
            .join("courses/dsa-visual-mastery/chapters/ch-01-linear-invariants/widgets/SlidingWindowInvariantSim.js")
            .is_file());
        assert!(output_dir
            .join("courses/dsa-visual-mastery/chapters/ch-02-trees-tries-graphs/widgets/DijkstraFrontierSim.js")
            .is_file());

        // Verify private Slack URI in chapter 1 manifest was scrubbed
        let exported_ch1: ChapterManifest = serde_json::from_str(
            &fs::read_to_string(
                output_dir.join(
                    "courses/production-llm-rag/chapters/ch-01-chunking-and-lexical/manifest.json",
                ),
            )
            .unwrap(),
        )
        .unwrap();
        let exported_slack = exported_ch1
            .citations
            .iter()
            .find(|c| c.id == "cit-inc-609-chunk-override")
            .unwrap();
        assert!(exported_slack.uri.is_none());
        assert!(exported_slack
            .conflict_note
            .as_deref()
            .unwrap_or("")
            .contains("Overrides RFC-014"));

        // Verify planned chapter 3 was NOT falsely emitted as a ready manifest
        assert!(!output_dir
            .join("courses/production-llm-rag/chapters/ch-03-grounded-generation-guardrails/manifest.json")
            .exists());
    }
}
