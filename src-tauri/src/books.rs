//! Interactive Book storage: `courses/<slug>/book.json` and `chapters/<chapterId>/`.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use crate::manifest_schema::{
    is_valid_book_entity_id, validate_blueprint_file, validate_blueprint_semantics,
    validate_chapter_artifacts, BookBlueprint, ChapterManifest, ChapterStatus,
};

pub fn chapter_dir(course_dir: &Path, chapter_id: &str) -> Result<PathBuf, String> {
    if !is_valid_book_entity_id(chapter_id) {
        return Err(format!("Unsafe or invalid chapter id: {chapter_id}"));
    }
    Ok(course_dir.join("chapters").join(chapter_id))
}

fn write_blueprint(course_dir: &Path, book: &BookBlueprint) -> Result<(), String> {
    let json = serde_json::to_string_pretty(book)
        .map_err(|e| format!("Failed to serialize book.json: {e}"))?;
    // Write then rename, so a crash cannot leave a truncated syllabus behind.
    let temp = course_dir.join(".book.json.tmp");
    fs::write(&temp, format!("{json}\n")).map_err(|e| format!("Failed to write book.json: {e}"))?;
    fs::rename(&temp, course_dir.join("book.json"))
        .map_err(|e| format!("Failed to replace book.json: {e}"))
}

/// Chapter status follows the files on disk, so a crash mid-compile or a syllabus
/// edit can never leave a chapter marked ready when it is not.
fn reconcile_statuses(course_dir: &Path, book: &mut BookBlueprint) {
    let slug = book.request.slug.clone();
    for chapter in &mut book.chapters {
        chapter.status = if validate_chapter_artifacts(course_dir, &slug, chapter).is_ok() {
            ChapterStatus::Ready
        } else {
            ChapterStatus::Planned
        };
    }
}

pub fn set_chapter_status(
    course_dir: &Path,
    slug: &str,
    chapter_id: &str,
    status: ChapterStatus,
) -> Result<(), String> {
    let mut book = validate_blueprint_file(course_dir, slug).map_err(|e| e.join("\n"))?;
    // The learner may have deleted the chapter while it was compiling.
    if let Some(chapter) = book.chapters.iter_mut().find(|c| c.id == chapter_id) {
        chapter.status = status;
        write_blueprint(course_dir, &book)?;
    }
    Ok(())
}

/// Resolves `relative` under `courses_root`, rejecting symlinks that leave it.
fn confined_file(courses_root: &Path, relative: &Path) -> Result<Option<PathBuf>, String> {
    let root = match fs::canonicalize(courses_root) {
        Ok(root) => root,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(format!("Failed to resolve courses directory: {err}")),
    };
    match fs::canonicalize(root.join(relative)) {
        Ok(file) if file.starts_with(&root) => Ok(Some(file)),
        Ok(_) => Err("Path escapes confined courses directory".to_string()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("Failed to resolve {}: {err}", relative.display())),
    }
}

pub fn read_book(courses_root: &Path, slug: &str) -> Result<Option<BookBlueprint>, String> {
    let Some(file) = confined_file(courses_root, &Path::new(slug).join("book.json"))? else {
        return Ok(None);
    };
    let course_dir = file.parent().ok_or("book.json has no parent directory")?;
    let mut book = validate_blueprint_file(course_dir, slug).map_err(|e| e.join("\n"))?;
    reconcile_statuses(course_dir, &mut book);
    Ok(Some(book))
}

pub fn read_chapter(
    courses_root: &Path,
    slug: &str,
    chapter_id: &str,
) -> Result<Option<ChapterManifest>, String> {
    let relative = chapter_dir(Path::new(slug), chapter_id)?.join("manifest.json");
    let Some(file) = confined_file(courses_root, &relative)? else {
        return Ok(None);
    };
    let raw = fs::read_to_string(&file).map_err(|e| format!("Failed to read chapter: {e}"))?;
    serde_json::from_str(&raw)
        .map(Some)
        .map_err(|e| format!("Invalid chapter manifest: {e}"))
}

/// Saves the learner's edited syllabus and `request.json`. Compiled chapters are kept
/// on disk even when they leave the syllabus, so an accidental delete is recoverable.
pub fn save_blueprint(courses_root: &Path, mut book: BookBlueprint) -> Result<BookBlueprint, String> {
    let slug = book.request.slug.clone();
    let errors = validate_blueprint_semantics(&book, &slug);
    if !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    let course_dir = courses_root.join(&slug);
    if course_dir.join("manifest.json").exists() {
        return Err(format!(
            "\"{slug}\" is already a Study Sprint. Choose another slug for this book."
        ));
    }
    fs::create_dir_all(&course_dir)
        .map_err(|e| format!("Failed to create course directory: {e}"))?;
    let request = serde_json::to_string_pretty(&book.request)
        .map_err(|e| format!("Failed to serialize request.json: {e}"))?;
    fs::write(course_dir.join("request.json"), format!("{request}\n"))
        .map_err(|e| format!("Failed to write request.json: {e}"))?;
    reconcile_statuses(&course_dir, &mut book);
    write_blueprint(&course_dir, &book)?;
    Ok(book)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempRoot(PathBuf);

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn copy_dir(from: &Path, to: &Path) {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap().flatten() {
            let target = to.join(entry.file_name());
            if entry.path().is_dir() {
                copy_dir(&entry.path(), &target);
            } else {
                fs::copy(entry.path(), target).unwrap();
            }
        }
    }

    fn copy_book_fixture(name: &str) -> (PathBuf, TempRoot) {
        let temp = std::env::temp_dir().join(format!("atelier-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp);
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("packages/schema/fixtures");
        let root = temp.join("courses");
        copy_dir(&fixtures, &root);
        (root, TempRoot(temp))
    }

    #[test]
    fn saves_and_reads_books_with_statuses_derived_from_disk() {
        let (root, _guard) = copy_book_fixture("books-status");
        let slug = "retrieval-foundations";

        let mut book = read_book(&root, slug).unwrap().expect("book exists");
        assert_eq!(book.chapters[0].status, ChapterStatus::Ready);
        assert_eq!(book.chapters[1].status, ChapterStatus::Planned);
        assert!(read_chapter(&root, slug, "ch-01-lexical-search").unwrap().is_some());
        assert!(read_chapter(&root, slug, "ch-02-dense-retrieval").unwrap().is_none());

        // A client cannot mark an uncompiled chapter ready.
        book.chapters[1].status = ChapterStatus::Ready;
        let mut added = book.chapters[0].lesson_outlines[0].clone();
        added.id = "stemming".to_string();
        added.estimated_minutes = 5;
        book.chapters[0].lesson_outlines.push(added);
        let saved = save_blueprint(&root, book).unwrap();
        assert_eq!(saved.chapters[0].status, ChapterStatus::Planned);
        assert_eq!(saved.chapters[1].status, ChapterStatus::Planned);
    }

    #[test]
    fn rejects_unsafe_chapter_ids_and_sprint_slug_collisions() {
        let (root, _guard) = copy_book_fixture("books-confine");
        let slug = "retrieval-foundations";
        assert!(read_chapter(&root, slug, "../../etc").is_err());

        let book = read_book(&root, slug).unwrap().unwrap();
        fs::write(root.join(slug).join("manifest.json"), "{}").unwrap();
        assert!(save_blueprint(&root, book).unwrap_err().contains("already a Study Sprint"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_a_book_symlinked_from_outside_the_courses_root() {
        let (root, _guard) = copy_book_fixture("books-symlink");
        let outside = root.parent().unwrap().join("outside.json");
        fs::rename(root.join("retrieval-foundations/book.json"), &outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("retrieval-foundations/book.json")).unwrap();
        assert!(read_book(&root, "retrieval-foundations").is_err());
    }
}
