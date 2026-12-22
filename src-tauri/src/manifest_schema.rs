use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use crate::widget_compiler::compile_tsx_widget;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesignStudioId {
    Editorial,
    Instrument,
    Spatial,
}

impl Default for DesignStudioId {
    fn default() -> Self {
        Self::Editorial
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LearningModeId {
    #[serde(rename = "ultralearning")]
    Ultralearning,
    #[serde(rename = "make-it-stick")]
    MakeItStick,
    #[serde(rename = "deliberate-practice")]
    DeliberatePractice,
    #[serde(rename = "explorable")]
    Explorable,
    #[serde(rename = "teach-back")]
    TeachBack,
    #[serde(rename = "bloom-2sigma")]
    Bloom2Sigma,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CourseGoal {
    ConceptualFluency,
    OnCallReadiness,
    BuildFromScratch,
    ExamMastery,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PriorKnowledge {
    Novice,
    Intermediate,
    SeniorAdjacent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimeBudget {
    pub days: u32,
    pub minutes_per_day: u32,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CourseSources {
    #[serde(default = "default_true")]
    pub use_web_search: bool,
    #[serde(default = "default_true")]
    pub use_context7: bool,
    #[serde(default)]
    pub confluence_spaces: Vec<String>,
    #[serde(default)]
    pub jira_projects: Vec<String>,
    #[serde(default)]
    pub slack_channels: Vec<String>,
    #[serde(default)]
    pub github_repos: Vec<String>,
    #[serde(default)]
    pub local_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CourseRequest {
    pub slug: String,
    pub topic: String,
    pub goal: CourseGoal,
    pub time_budget: TimeBudget,
    pub prior_knowledge: PriorKnowledge,
    pub mode_weights: HashMap<LearningModeId, f64>,
    pub sources: CourseSources,
    #[serde(default)]
    pub preferred_studio: DesignStudioId,
    #[serde(default = "default_true")]
    pub allow_dynamic_studio_switch: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CitationSourceType {
    Confluence,
    Jira,
    Slack,
    Github,
    GoogleDoc,
    Web,
    Paper,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CitationStatus {
    Authoritative,
    SupersededByNewer,
    TribalOverride,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProvenanceCitation {
    pub id: String,
    pub source_type: CitationSourceType,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
    pub timestamp: String,
    pub status: CitationStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conflict_note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RetrievalTiming {
    PreTest,
    InterleavedCheck,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RetrievalOption {
    pub id: String,
    pub label: String,
    pub diagnostic_feedback: String,
}

fn default_step() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetParamSpec {
    pub min: f64,
    pub max: f64,
    #[serde(default = "default_step")]
    pub step: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub precision: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SandboxRuntime {
    Typescript,
    PythonPyodide,
    Sql,
    JsonPayload,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JsonAssertionOp {
    Eq,
    Neq,
    Gt,
    Gte,
    Lt,
    Lte,
    Includes,
    Matches,
    Exists,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum FaultAssertionSpec {
    #[serde(rename_all = "camelCase")]
    JsonField {
        id: String,
        label: String,
        path: String,
        op: JsonAssertionOp,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expected: Option<serde_json::Value>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        failure_message: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CodePattern {
        id: String,
        label: String,
        pattern: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        flags: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        negate: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        failure_message: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    TsEval {
        id: String,
        label: String,
        test_code: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        failure_message: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum LessonBlock {
    #[serde(rename_all = "camelCase")]
    Prose {
        markdown: String,
        #[serde(default)]
        citation_ids: Vec<String>,
    },
    #[serde(rename_all = "camelCase")]
    RetrievalGate {
        mode_origin: LearningModeId,
        timing: RetrievalTiming,
        prompt: String,
        options: Vec<RetrievalOption>,
        correct_option_id: String,
    },
    #[serde(rename_all = "camelCase")]
    InteractiveWidget {
        mode_origin: LearningModeId,
        widget_component: String,
        caption: String,
        initial_params: HashMap<String, f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        param_specs: Option<HashMap<String, WidgetParamSpec>>,
    },
    #[serde(rename_all = "camelCase")]
    FaultSandbox {
        mode_origin: LearningModeId,
        runtime: SandboxRuntime,
        scenario_title: String,
        broken_code: String,
        hint_ladder: Vec<String>,
        assertions_description: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        assertions: Option<Vec<FaultAssertionSpec>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reference_solution: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    FeynmanChallenger {
        mode_origin: LearningModeId,
        persona: String,
        opening_challenge: String,
        edge_case_probes: Vec<String>,
        rubric_key_points: Vec<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NodePosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConceptNode {
    pub id: String,
    pub title: String,
    pub day_index: u32,
    pub estimated_minutes: u32,
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub pruned_by_time_budget: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prune_reason: Option<String>,
    pub active_modes: Vec<LearningModeId>,
    pub position: NodePosition,
    pub blocks: Vec<LessonBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CalibrationQuestion {
    pub id: String,
    pub unlocks_node_id: String,
    pub question: String,
    pub options: Vec<String>,
    pub correct_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capstone {
    pub title: String,
    pub brief: String,
    pub estimated_minutes: u32,
    pub evaluation_rubric: Vec<String>,
}

/// Strict Rust `serde` mirror of `CourseManifestSchema` in `packages/schema/src/index.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CourseManifest {
    pub version: String,
    pub compiled_at: String,
    pub request: CourseRequest,
    pub citations: Vec<ProvenanceCitation>,
    pub calibration_questions: Vec<CalibrationQuestion>,
    pub nodes: Vec<ConceptNode>,
    pub capstone: Capstone,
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

fn detect_prerequisite_cycle(nodes: &[ConceptNode]) -> Option<Vec<String>> {
    let by_id: HashMap<&str, &ConceptNode> = nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut visiting = HashSet::<&str>::new();
    let mut visited = HashSet::<&str>::new();

    fn dfs<'a>(
        id: &'a str,
        stack: &mut Vec<&'a str>,
        by_id: &HashMap<&'a str, &'a ConceptNode>,
        visiting: &mut HashSet<&'a str>,
        visited: &mut HashSet<&'a str>,
    ) -> Option<Vec<String>> {
        if visiting.contains(id) {
            let start = stack.iter().position(|&s| s == id).unwrap_or(0);
            let mut cycle: Vec<String> = stack[start..].iter().map(|s| (*s).to_string()).collect();
            cycle.push(id.to_string());
            return Some(cycle);
        }
        if visited.contains(id) {
            return None;
        }
        visiting.insert(id);
        stack.push(id);
        if let Some(node) = by_id.get(id) {
            for prereq in &node.prerequisites {
                if let Some(cycle) = dfs(prereq.as_str(), stack, by_id, visiting, visited) {
                    return Some(cycle);
                }
            }
        }
        stack.pop();
        visiting.remove(id);
        visited.insert(id);
        None
    }

    let mut stack = Vec::new();
    for node in nodes {
        if let Some(cycle) = dfs(
            node.id.as_str(),
            &mut stack,
            &by_id,
            &mut visiting,
            &mut visited,
        ) {
            return Some(cycle);
        }
    }
    None
}

/// Validates a parsed `CourseManifest` against all structural, DAG, citation,
/// modeOrigin, and time-budget invariants.
pub fn validate_manifest_semantics(
    manifest: &CourseManifest,
    expected_slug: &str,
) -> Vec<String> {
    let mut errors = Vec::new();

    if manifest.version != "1.0" {
        errors.push(format!(
            "manifest.json: version must be \"1.0\" (got \"{}\")",
            manifest.version
        ));
    }

    if !is_valid_slug(&manifest.request.slug) {
        errors.push(format!(
            "manifest.json: request.slug \"{}\" must match ^[a-z0-9-]+$",
            manifest.request.slug
        ));
    }
    if manifest.request.slug != expected_slug {
        errors.push(format!(
            "manifest.json: request.slug \"{}\" does not match target course slug \"{expected_slug}\"",
            manifest.request.slug
        ));
    }
    if manifest.request.topic.trim().len() < 3 {
        errors.push("manifest.json: request.topic must be at least 3 characters".to_string());
    }
    if !(1..=60).contains(&manifest.request.time_budget.days) {
        errors.push(format!(
            "manifest.json: request.timeBudget.days must be between 1 and 60 (got {})",
            manifest.request.time_budget.days
        ));
    }
    if !(15..=360).contains(&manifest.request.time_budget.minutes_per_day) {
        errors.push(format!(
            "manifest.json: request.timeBudget.minutesPerDay must be between 15 and 360 (got {})",
            manifest.request.time_budget.minutes_per_day
        ));
    }

    let weight_sum: f64 = manifest.request.mode_weights.values().sum();
    if (weight_sum - 100.0).abs() > 0.01 {
        errors.push(format!(
            "manifest.json: request.modeWeights must sum to 100 (got {weight_sum})"
        ));
    }

    if manifest.nodes.is_empty() {
        errors.push("manifest.json: nodes must contain at least 1 ConceptNode".to_string());
    }

    let mut node_ids = HashSet::new();
    for node in &manifest.nodes {
        if !node_ids.insert(node.id.as_str()) {
            errors.push(format!("manifest.json: duplicate node id \"{}\"", node.id));
        }
        if node.day_index < 1 {
            errors.push(format!(
                "manifest.json: node \"{}\" dayIndex must be >= 1",
                node.id
            ));
        }
        if node.estimated_minutes < 5 {
            errors.push(format!(
                "manifest.json: node \"{}\" estimatedMinutes must be >= 5",
                node.id
            ));
        }
    }

    for node in &manifest.nodes {
        for prereq in &node.prerequisites {
            if !node_ids.contains(prereq.as_str()) {
                errors.push(format!(
                    "manifest.json: node \"{}\" references unknown prerequisite \"{prereq}\"",
                    node.id
                ));
            }
        }
    }

    if let Some(cycle) = detect_prerequisite_cycle(&manifest.nodes) {
        errors.push(format!(
            "manifest.json: prerequisite DAG cycle detected: {}",
            cycle.join(" -> ")
        ));
    }

    let citation_ids: HashSet<&str> = manifest.citations.iter().map(|c| c.id.as_str()).collect();
    for node in &manifest.nodes {
        for (idx, block) in node.blocks.iter().enumerate() {
            match block {
                LessonBlock::Prose { citation_ids: refs, .. } => {
                    for cid in refs {
                        if !citation_ids.contains(cid.as_str()) {
                            errors.push(format!(
                                "manifest.json: node \"{}\" block[{idx}] references unknown citationId \"{cid}\"",
                                node.id
                            ));
                        }
                    }
                }
                LessonBlock::RetrievalGate {
                    mode_origin,
                    options,
                    correct_option_id,
                    ..
                } => {
                    if *mode_origin != LearningModeId::MakeItStick {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] retrieval-gate modeOrigin must be \"make-it-stick\"",
                            node.id
                        ));
                    }
                    if !options.iter().any(|o| o.id == *correct_option_id) {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] retrieval-gate correctOptionId \"{correct_option_id}\" not found in options",
                            node.id
                        ));
                    }
                }
                LessonBlock::InteractiveWidget {
                    mode_origin,
                    widget_component,
                    ..
                } => {
                    if !matches!(
                        mode_origin,
                        LearningModeId::Explorable | LearningModeId::Ultralearning
                    ) {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] interactive-widget modeOrigin must be \"explorable\" or \"ultralearning\"",
                            node.id
                        ));
                    }
                    if !is_valid_widget_ident(widget_component) {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] invalid widgetComponent identifier \"{widget_component}\"",
                            node.id
                        ));
                    }
                }
                LessonBlock::FaultSandbox {
                    mode_origin,
                    hint_ladder,
                    ..
                } => {
                    if !matches!(
                        mode_origin,
                        LearningModeId::DeliberatePractice | LearningModeId::Ultralearning
                    ) {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] fault-sandbox modeOrigin must be \"deliberate-practice\" or \"ultralearning\"",
                            node.id
                        ));
                    }
                    if !(1..=3).contains(&hint_ladder.len()) {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] fault-sandbox hintLadder must have 1..=3 items",
                            node.id
                        ));
                    }
                }
                LessonBlock::FeynmanChallenger {
                    mode_origin,
                    edge_case_probes,
                    rubric_key_points,
                    ..
                } => {
                    if *mode_origin != LearningModeId::TeachBack {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] feynman-challenger modeOrigin must be \"teach-back\"",
                            node.id
                        ));
                    }
                    if edge_case_probes.len() < 2 {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] feynman-challenger must have at least 2 edgeCaseProbes",
                            node.id
                        ));
                    }
                    if rubric_key_points.len() < 2 {
                        errors.push(format!(
                            "manifest.json: node \"{}\" block[{idx}] feynman-challenger must have at least 2 rubricKeyPoints",
                            node.id
                        ));
                    }
                }
            }
        }
    }

    for q in &manifest.calibration_questions {
        if !node_ids.contains(q.unlocks_node_id.as_str()) {
            errors.push(format!(
                "manifest.json: calibrationQuestion \"{}\" references unknown unlocksNodeId \"{}\"",
                q.id, q.unlocks_node_id
            ));
        }
        if q.correct_index >= q.options.len() {
            errors.push(format!(
                "manifest.json: calibrationQuestion \"{}\" correctIndex {} out of bounds for {} options",
                q.id,
                q.correct_index,
                q.options.len()
            ));
        }
    }

    let budget_minutes = manifest
        .request
        .time_budget
        .days
        .saturating_mul(manifest.request.time_budget.minutes_per_day);
    let active_minutes: u32 = manifest
        .nodes
        .iter()
        .filter(|n| !n.pruned_by_time_budget)
        .map(|n| n.estimated_minutes)
        .sum::<u32>()
        .saturating_add(manifest.capstone.estimated_minutes);
    if active_minutes > budget_minutes {
        errors.push(format!(
            "manifest.json: active course minutes ({active_minutes}m) exceed timeBudget ({budget_minutes}m)"
        ));
    }

    errors
}

/// Validates `$APPDATA/courses/<slug>/manifest.json` against the strict Rust
/// `CourseManifest` schema AND runs `oxc` (`compile_tsx_widget`) on every
/// referenced `.tsx` widget file in `widgets/`.
pub fn validate_course_artifacts(
    course_dir: &Path,
    expected_slug: &str,
) -> Result<CourseManifest, Vec<String>> {
    let manifest_path = course_dir.join("manifest.json");
    let raw = match fs::read_to_string(&manifest_path) {
        Ok(content) => content,
        Err(err) => {
            return Err(vec![format!(
                "manifest.json: failed to read file at {}: {err}",
                manifest_path.display()
            )]);
        }
    };

    let manifest: CourseManifest = match serde_json::from_str(&raw) {
        Ok(parsed) => parsed,
        Err(err) => {
            return Err(vec![format!(
                "manifest.json:{}:{}: schema error: {err}",
                err.line(),
                err.column()
            )]);
        }
    };

    let mut diagnostics = validate_manifest_semantics(&manifest, expected_slug);

    // Collect every unique widget component referenced in manifest nodes.
    let mut referenced_widgets = Vec::<String>::new();
    let mut seen_widgets = HashSet::<String>::new();
    for node in &manifest.nodes {
        for block in &node.blocks {
            if let LessonBlock::InteractiveWidget {
                widget_component, ..
            } = block
            {
                if is_valid_widget_ident(widget_component)
                    && seen_widgets.insert(widget_component.clone())
                {
                    referenced_widgets.push(widget_component.clone());
                }
            }
        }
    }

    let canonical_course_dir = fs::canonicalize(course_dir).ok();
    for widget_name in referenced_widgets {
        let filename = format!("{widget_name}.tsx");
        let widget_path = course_dir.join("widgets").join(&filename);
        if !widget_path.exists() {
            diagnostics.push(format!(
                "widgets/{filename}: referenced by manifest.json but file does not exist"
            ));
            continue;
        }
        if let (Some(ref root), Ok(canon_widget)) =
            (&canonical_course_dir, fs::canonicalize(&widget_path))
        {
            if !canon_widget.starts_with(root) {
                diagnostics.push(format!(
                    "widgets/{filename}: path escapes course directory"
                ));
                continue;
            }
        }
        match fs::read_to_string(&widget_path) {
            Ok(source_tsx) => {
                if let Err(oxc_errors) = compile_tsx_widget(&source_tsx, &filename) {
                    diagnostics.extend(
                        oxc_errors
                            .into_iter()
                            .map(|e| format!("widgets/{e}")),
                    );
                }
            }
            Err(err) => {
                diagnostics.push(format!("widgets/{filename}: failed to read file: {err}"));
            }
        }
    }

    if diagnostics.is_empty() {
        Ok(manifest)
    } else {
        Err(diagnostics)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn validates_all_existing_repository_course_manifests_and_widgets() {
        let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .to_path_buf();
        let courses_root = workspace_root.join("courses");

        let mut checked = 0usize;
        for entry in fs::read_dir(&courses_root).expect("read courses dir") {
            let entry = entry.expect("dir entry");
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let manifest_path = path.join("manifest.json");
            if !manifest_path.exists() {
                continue;
            }
            let slug = path.file_name().unwrap().to_string_lossy().into_owned();
            let parsed = validate_course_artifacts(&path, &slug)
                .unwrap_or_else(|errs| panic!("course {slug} failed validation: {errs:?}"));
            assert_eq!(parsed.request.slug, slug);
            checked += 1;
        }
        assert!(checked >= 2, "expected at least 2 compiled seed courses");
    }
}
