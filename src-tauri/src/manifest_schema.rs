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
    // Aliases keep courses compiled before the mode rename loading.
    #[serde(rename = "real-world-practice", alias = "ultralearning")]
    RealWorldPractice,
    #[serde(rename = "active-recall", alias = "make-it-stick")]
    ActiveRecall,
    #[serde(rename = "deliberate-practice")]
    DeliberatePractice,
    #[serde(rename = "explorable")]
    Explorable,
    #[serde(rename = "teach-back")]
    TeachBack,
    #[serde(rename = "skip-what-you-know", alias = "bloom-2sigma")]
    SkipWhatYouKnow,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CourseFormat {
    #[default]
    Sprint,
    Book,
}

impl CourseFormat {
    pub fn max_budget_days(self) -> u32 {
        match self {
            Self::Sprint => 60,
            Self::Book => 84,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CourseRequest {
    pub slug: String,
    #[serde(default)]
    pub format: CourseFormat,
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
    #[serde(rename_all = "camelCase")]
    PyEval {
        id: String,
        label: String,
        test_code: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        failure_message: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkedExampleStep {
    pub title: String,
    pub explanation: String,
    #[serde(default)]
    pub highlight_lines: Vec<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annotations: Option<HashMap<String, String>>,
    #[serde(default)]
    pub state_rows: Vec<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub callout: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExerciseDifficulty {
    Warmup,
    Core,
    EdgeCase,
    InterviewTwist,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExerciseItem {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub difficulty: ExerciseDifficulty,
    pub runtime: SandboxRuntime,
    pub prompt: String,
    pub starter_code: String,
    pub visible_tests: Vec<FaultAssertionSpec>,
    #[serde(default)]
    pub hidden_tests: Vec<FaultAssertionSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub complexity_hint: Option<String>,
    pub hint_ladder: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_solution: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EstimatorInput {
    pub id: String,
    pub label: String,
    pub default: f64,
    pub min: f64,
    pub max: f64,
    #[serde(default = "default_step")]
    pub step: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub precision: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EstimatorFormula {
    pub id: String,
    pub label: String,
    pub expression: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub precision: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_expected: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_expected: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesignEstimator {
    pub inputs: Vec<EstimatorInput>,
    pub formulas: Vec<EstimatorFormula>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesignDecisionOption {
    pub id: String,
    pub label: String,
    pub trade_offs: String,
    pub failure_modes: String,
    pub latency_impact: String,
    pub cost_impact: String,
    pub recommended: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rationale: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesignDecisionCard {
    pub id: String,
    pub prompt: String,
    pub options: Vec<DesignDecisionOption>,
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
    #[serde(rename_all = "camelCase", alias = "feynman-challenger")]
    TeachBackChallenge {
        mode_origin: LearningModeId,
        persona: String,
        opening_challenge: String,
        edge_case_probes: Vec<String>,
        rubric_key_points: Vec<String>,
    },
    #[serde(rename_all = "camelCase")]
    WorkedExample {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode_origin: Option<LearningModeId>,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        language: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        steps: Vec<WorkedExampleStep>,
    },
    #[serde(rename_all = "camelCase")]
    ExerciseSet {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode_origin: Option<LearningModeId>,
        title: String,
        exercises: Vec<ExerciseItem>,
    },
    #[serde(rename_all = "camelCase")]
    DesignDrill {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode_origin: Option<LearningModeId>,
        title: String,
        scenario: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        estimator: Option<DesignEstimator>,
        #[serde(default)]
        decision_cards: Vec<DesignDecisionCard>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LessonOutline {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub objective: String,
    pub estimated_minutes: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ChapterStatus {
    #[default]
    Planned,
    Compiling,
    Ready,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChapterSources {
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
pub struct BookChapter {
    pub id: String,
    pub order: u32,
    pub title: String,
    pub summary: String,
    pub estimated_minutes: u32,
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub status: ChapterStatus,
    pub lesson_outlines: Vec<LessonOutline>,
    #[serde(default)]
    pub planned_visualizers: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter_sources: Option<ChapterSources>,
}

impl BookChapter {
    /// True when compiled nodes still cover every planned lesson.
    pub fn is_covered_by(&self, nodes: &[ConceptNode]) -> bool {
        self.lesson_outlines
            .iter()
            .all(|lesson| nodes.iter().any(|node| node.id == lesson.id))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectMilestone {
    pub id: String,
    pub title: String,
    pub brief: String,
    #[serde(default)]
    pub acceptance_checks: Vec<String>,
    #[serde(default)]
    pub rubric: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MilestoneProject {
    pub id: String,
    pub title: String,
    pub unlocks_after_chapter_id: String,
    pub estimated_minutes: u32,
    pub brief: String,
    #[serde(default)]
    pub supports_local_workspace: bool,
    pub milestones: Vec<ProjectMilestone>,
}

/// Strict Rust `serde` mirror of `BookBlueprintSchema` in `packages/schema/src/index.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BookBlueprint {
    pub version: String,
    pub compiled_at: String,
    pub request: CourseRequest,
    pub chapters: Vec<BookChapter>,
    #[serde(default)]
    pub projects: Vec<MilestoneProject>,
}

/// Strict Rust `serde` mirror of `ChapterManifestSchema` in `packages/schema/src/index.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChapterManifest {
    pub version: String,
    pub compiled_at: String,
    pub book_slug: String,
    pub chapter_id: String,
    pub citations: Vec<ProvenanceCitation>,
    pub calibration_questions: Vec<CalibrationQuestion>,
    pub nodes: Vec<ConceptNode>,
}

/// Kebab-case id that is safe as a folder name under `chapters/`.
pub fn is_valid_book_entity_id(id: &str) -> bool {
    id.len() <= 80
        && id.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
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

fn is_valid_formula_ident(name: &str) -> bool {
    let mut bytes = name.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    (first.is_ascii_alphabetic() || first == b'_')
        && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_')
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

/// Validates node ids, the prerequisite DAG, citations, block rules, and calibration
/// links. `label` names the manifest file in every diagnostic.
fn validate_nodes(
    label: &str,
    nodes: &[ConceptNode],
    citations: &[ProvenanceCitation],
    calibration_questions: &[CalibrationQuestion],
) -> Vec<String> {
    let mut errors = Vec::new();

    if nodes.is_empty() {
        errors.push(format!("{label}: nodes must contain at least 1 ConceptNode"));
    }

    let mut node_ids = HashSet::new();
    for node in nodes {
        if !node_ids.insert(node.id.as_str()) {
            errors.push(format!("{label}: duplicate node id \"{}\"", node.id));
        }
        if node.day_index < 1 {
            errors.push(format!(
                "{label}: node \"{}\" dayIndex must be >= 1",
                node.id
            ));
        }
        if node.estimated_minutes < 5 {
            errors.push(format!(
                "{label}: node \"{}\" estimatedMinutes must be >= 5",
                node.id
            ));
        }
    }

    for node in nodes {
        for prereq in &node.prerequisites {
            if !node_ids.contains(prereq.as_str()) {
                errors.push(format!(
                    "{label}: node \"{}\" references unknown prerequisite \"{prereq}\"",
                    node.id
                ));
            }
        }
    }

    if let Some(cycle) = detect_prerequisite_cycle(nodes) {
        errors.push(format!(
            "{label}: prerequisite DAG cycle detected: {}",
            cycle.join(" -> ")
        ));
    }

    let citation_ids: HashSet<&str> = citations.iter().map(|c| c.id.as_str()).collect();
    for node in nodes {
        for (idx, block) in node.blocks.iter().enumerate() {
            match block {
                LessonBlock::Prose { citation_ids: refs, .. } => {
                    for cid in refs {
                        if !citation_ids.contains(cid.as_str()) {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] references unknown citationId \"{cid}\"",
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
                    if *mode_origin != LearningModeId::ActiveRecall {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] retrieval-gate modeOrigin must be \"active-recall\"",
                            node.id
                        ));
                    }
                    if !options.iter().any(|o| o.id == *correct_option_id) {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] retrieval-gate correctOptionId \"{correct_option_id}\" not found in options",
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
                        LearningModeId::Explorable | LearningModeId::RealWorldPractice
                    ) {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] interactive-widget modeOrigin must be \"explorable\" or \"real-world-practice\"",
                            node.id
                        ));
                    }
                    if !is_valid_widget_ident(widget_component) {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] invalid widgetComponent identifier \"{widget_component}\"",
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
                        LearningModeId::DeliberatePractice | LearningModeId::RealWorldPractice
                    ) {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] fault-sandbox modeOrigin must be \"deliberate-practice\" or \"real-world-practice\"",
                            node.id
                        ));
                    }
                    if !(1..=3).contains(&hint_ladder.len()) {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] fault-sandbox hintLadder must have 1..=3 items",
                            node.id
                        ));
                    }
                }
                LessonBlock::TeachBackChallenge {
                    mode_origin,
                    edge_case_probes,
                    rubric_key_points,
                    ..
                } => {
                    if *mode_origin != LearningModeId::TeachBack {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] teach-back-challenge modeOrigin must be \"teach-back\"",
                            node.id
                        ));
                    }
                    if edge_case_probes.len() < 2 {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] teach-back-challenge must have at least 2 edgeCaseProbes",
                            node.id
                        ));
                    }
                    if rubric_key_points.len() < 2 {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] teach-back-challenge must have at least 2 rubricKeyPoints",
                            node.id
                        ));
                    }
                }
                LessonBlock::WorkedExample { title, steps, .. } => {
                    if title.trim().is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] worked-example title must not be empty",
                            node.id
                        ));
                    }
                    if steps.is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] worked-example must have at least 1 step",
                            node.id
                        ));
                    }
                    for (step_idx, step) in steps.iter().enumerate() {
                        if step.title.trim().is_empty() || step.explanation.trim().is_empty() {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] worked-example step[{step_idx}] title and explanation must not be empty",
                                node.id
                            ));
                        }
                        if step.highlight_lines.iter().any(|&line| line < 1) {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] worked-example step[{step_idx}] highlightLines must be >= 1",
                                node.id
                            ));
                        }
                    }
                }
                LessonBlock::ExerciseSet {
                    title, exercises, ..
                } => {
                    if title.trim().is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] exercise-set title must not be empty",
                            node.id
                        ));
                    }
                    if exercises.is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] exercise-set must have at least 1 exercise",
                            node.id
                        ));
                    }
                    let mut seen_ex = HashSet::new();
                    for ex in exercises {
                        if !seen_ex.insert(ex.id.as_str()) {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] duplicate exercise id \"{}\"",
                                node.id, ex.id
                            ));
                        }
                        if ex.visible_tests.is_empty() {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] exercise \"{}\" must have at least 1 visible test",
                                node.id, ex.id
                            ));
                        }
                        if !(1..=3).contains(&ex.hint_ladder.len()) {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] exercise \"{}\" hintLadder must have 1..=3 items",
                                node.id, ex.id
                            ));
                        }
                    }
                }
                LessonBlock::DesignDrill {
                    title,
                    scenario,
                    estimator,
                    decision_cards,
                    ..
                } => {
                    if title.trim().is_empty() || scenario.trim().is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] design-drill title and scenario must not be empty",
                            node.id
                        ));
                    }
                    if estimator.is_none() && decision_cards.is_empty() {
                        errors.push(format!(
                            "{label}: node \"{}\" block[{idx}] design-drill must include an estimator or at least 1 decisionCard",
                            node.id
                        ));
                    }
                    if let Some(est) = estimator {
                        if est.inputs.is_empty() || est.formulas.is_empty() {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] design-drill estimator requires at least 1 input and 1 formula",
                                node.id
                            ));
                        }
                        for inp in &est.inputs {
                            if !is_valid_formula_ident(&inp.id) {
                                errors.push(format!(
                                    "{label}: node \"{}\" block[{idx}] estimator input id \"{}\" must be a valid identifier",
                                    node.id, inp.id
                                ));
                            }
                            if inp.min > inp.max {
                                errors.push(format!(
                                    "{label}: node \"{}\" block[{idx}] estimator input \"{}\" min must be <= max",
                                    node.id, inp.id
                                ));
                            }
                            if inp.default < inp.min || inp.default > inp.max {
                                errors.push(format!(
                                    "{label}: node \"{}\" block[{idx}] estimator input \"{}\" default must be within [min, max]",
                                    node.id, inp.id
                                ));
                            }
                            if inp.step <= 0.0 {
                                errors.push(format!(
                                    "{label}: node \"{}\" block[{idx}] estimator input \"{}\" step must be > 0",
                                    node.id, inp.id
                                ));
                            }
                        }
                        for formula in &est.formulas {
                            if !is_valid_formula_ident(&formula.id) {
                                errors.push(format!(
                                    "{label}: node \"{}\" block[{idx}] estimator formula id \"{}\" must be a valid identifier",
                                    node.id, formula.id
                                ));
                            }
                        }
                    }
                    for card in decision_cards {
                        if card.options.len() < 2 {
                            errors.push(format!(
                                "{label}: node \"{}\" block[{idx}] decisionCard \"{}\" must have at least 2 options",
                                node.id, card.id
                            ));
                        }
                    }
                }
            }
        }
    }

    for q in calibration_questions {
        if !node_ids.contains(q.unlocks_node_id.as_str()) {
            errors.push(format!(
                "{label}: calibrationQuestion \"{}\" references unknown unlocksNodeId \"{}\"",
                q.id, q.unlocks_node_id
            ));
        }
        if q.correct_index >= q.options.len() {
            errors.push(format!(
                "{label}: calibrationQuestion \"{}\" correctIndex {} out of bounds for {} options",
                q.id,
                q.correct_index,
                q.options.len()
            ));
        }
    }

    errors
}

/// Validates request fields shared by `manifest.json` and `book.json`.
fn validate_request(label: &str, request: &CourseRequest, expected_slug: &str) -> Vec<String> {
    let mut errors = Vec::new();
    if !is_valid_slug(&request.slug) {
        errors.push(format!(
            "{label}: request.slug \"{}\" must match ^[a-z0-9-]+$",
            request.slug
        ));
    }
    if request.slug != expected_slug {
        errors.push(format!(
            "{label}: request.slug \"{}\" does not match target course slug \"{expected_slug}\"",
            request.slug
        ));
    }
    if request.topic.trim().len() < 3 {
        errors.push(format!("{label}: request.topic must be at least 3 characters"));
    }
    let max_days = request.format.max_budget_days();
    if !(1..=max_days).contains(&request.time_budget.days) {
        errors.push(format!(
            "{label}: request.timeBudget.days must be between 1 and {max_days} (got {})",
            request.time_budget.days
        ));
    }
    if !(15..=360).contains(&request.time_budget.minutes_per_day) {
        errors.push(format!(
            "{label}: request.timeBudget.minutesPerDay must be between 15 and 360 (got {})",
            request.time_budget.minutes_per_day
        ));
    }
    let weight_sum: f64 = request.mode_weights.values().sum();
    if (weight_sum - 100.0).abs() > 0.01 {
        errors.push(format!(
            "{label}: request.modeWeights must sum to 100 (got {weight_sum})"
        ));
    }
    errors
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

    errors.extend(validate_request("manifest.json", &manifest.request, expected_slug));
    if manifest.request.format == CourseFormat::Book {
        errors.push(
            "manifest.json: format \"book\" courses must use book.json, not manifest.json"
                .to_string(),
        );
    }

    errors.extend(validate_nodes(
        "manifest.json",
        &manifest.nodes,
        &manifest.citations,
        &manifest.calibration_questions,
    ));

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

/// Compiles every widget referenced by `nodes` from `base_dir/widgets/` with `oxc`.
/// `prefix` is the path of `base_dir` relative to the course, for diagnostics.
fn validate_widgets(base_dir: &Path, prefix: &str, nodes: &[ConceptNode]) -> Vec<String> {
    let mut diagnostics = Vec::new();

    // Collect every unique widget component referenced in manifest nodes.
    let mut referenced_widgets = Vec::<String>::new();
    let mut seen_widgets = HashSet::<String>::new();
    for node in nodes {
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

    let canonical_base_dir = fs::canonicalize(base_dir).ok();
    for widget_name in referenced_widgets {
        let filename = format!("{widget_name}.tsx");
        let widget_path = base_dir.join("widgets").join(&filename);
        if !widget_path.exists() {
            diagnostics.push(format!(
                "{prefix}widgets/{filename}: referenced by manifest.json but file does not exist"
            ));
            continue;
        }
        if let (Some(ref root), Ok(canon_widget)) =
            (&canonical_base_dir, fs::canonicalize(&widget_path))
        {
            if !canon_widget.starts_with(root) {
                diagnostics.push(format!(
                    "{prefix}widgets/{filename}: path escapes course directory"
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
                            .map(|e| format!("{prefix}widgets/{e}")),
                    );
                }
            }
            Err(err) => {
                diagnostics.push(format!("{prefix}widgets/{filename}: failed to read file: {err}"));
            }
        }
    }

    diagnostics
}

/// Validates a parsed `book.json`. Mirrors `validateBookBlueprintSemantics` in
/// `packages/schema/src/index.ts`, plus the id and length rules Zod enforces there.
pub fn validate_blueprint_semantics(book: &BookBlueprint, expected_slug: &str) -> Vec<String> {
    const LABEL: &str = "book.json";
    let mut errors = validate_request(LABEL, &book.request, expected_slug);

    if book.version != "1.0" {
        errors.push(format!(
            "{LABEL}: version must be \"1.0\" (got \"{}\")",
            book.version
        ));
    }
    if book.request.format != CourseFormat::Book {
        errors.push(format!("{LABEL}: request.format must be \"book\""));
    }
    if book.chapters.is_empty() {
        errors.push(format!("{LABEL}: chapters must contain at least 1 chapter"));
    }

    let mut check_entity = |kind: &str, id: &str, title: &str| {
        if !is_valid_book_entity_id(id) {
            errors.push(format!("{LABEL}: {kind} id \"{id}\" must be lowercase kebab-case"));
        }
        if title.trim().is_empty() {
            errors.push(format!("{LABEL}: {kind} \"{id}\" needs a title"));
        }
    };
    for chapter in &book.chapters {
        check_entity("chapter", &chapter.id, &chapter.title);
        for lesson in &chapter.lesson_outlines {
            check_entity("lesson", &lesson.id, &lesson.title);
        }
    }
    for project in &book.projects {
        check_entity("project", &project.id, &project.title);
        for milestone in &project.milestones {
            check_entity("milestone", &milestone.id, &milestone.title);
        }
    }

    let mut earlier_ids = HashSet::<&str>::new();
    for (index, chapter) in book.chapters.iter().enumerate() {
        let id = chapter.id.as_str();
        let expected_order = index as u32 + 1;
        if chapter.order != expected_order {
            errors.push(format!(
                "{LABEL}: chapter \"{id}\" order must be {expected_order} (got {})",
                chapter.order
            ));
        }
        for prereq in &chapter.prerequisites {
            if !earlier_ids.contains(prereq.as_str()) {
                errors.push(format!(
                    "{LABEL}: chapter \"{id}\" prerequisite \"{prereq}\" must be an earlier chapter"
                ));
            }
        }
        if chapter.lesson_outlines.is_empty() {
            errors.push(format!("{LABEL}: chapter \"{id}\" needs at least 1 lesson"));
        }
        let mut lesson_ids = HashSet::new();
        let mut lesson_minutes = 0u32;
        for lesson in &chapter.lesson_outlines {
            if !lesson_ids.insert(lesson.id.as_str()) {
                errors.push(format!(
                    "{LABEL}: chapter \"{id}\" has duplicate lesson id \"{}\"",
                    lesson.id
                ));
            }
            if lesson.estimated_minutes < 5 {
                errors.push(format!(
                    "{LABEL}: lesson \"{}\" estimatedMinutes must be >= 5",
                    lesson.id
                ));
            }
            lesson_minutes = lesson_minutes.saturating_add(lesson.estimated_minutes);
        }
        if chapter.estimated_minutes < 5 {
            errors.push(format!(
                "{LABEL}: chapter \"{id}\" estimatedMinutes must be >= 5"
            ));
        }
        if lesson_minutes > chapter.estimated_minutes {
            errors.push(format!(
                "{LABEL}: chapter \"{id}\" lessons total {lesson_minutes}m but the chapter allows {}m",
                chapter.estimated_minutes
            ));
        }
        if !earlier_ids.insert(id) {
            errors.push(format!("{LABEL}: duplicate chapter id \"{id}\""));
        }
    }

    let mut project_ids = HashSet::new();
    for project in &book.projects {
        let id = project.id.as_str();
        if !project_ids.insert(id) {
            errors.push(format!("{LABEL}: duplicate project id \"{id}\""));
        }
        if !earlier_ids.contains(project.unlocks_after_chapter_id.as_str()) {
            errors.push(format!(
                "{LABEL}: project \"{id}\" unlocks after unknown chapter \"{}\"",
                project.unlocks_after_chapter_id
            ));
        }
        if project.estimated_minutes < 5 {
            errors.push(format!(
                "{LABEL}: project \"{id}\" estimatedMinutes must be >= 5"
            ));
        }
        if project.milestones.is_empty() {
            errors.push(format!("{LABEL}: project \"{id}\" needs at least 1 milestone"));
        }
        let mut milestone_ids = HashSet::new();
        for milestone in &project.milestones {
            if !milestone_ids.insert(milestone.id.as_str()) {
                errors.push(format!(
                    "{LABEL}: project \"{id}\" has duplicate milestone id \"{}\"",
                    milestone.id
                ));
            }
        }
    }

    let budget = book
        .request
        .time_budget
        .days
        .saturating_mul(book.request.time_budget.minutes_per_day);
    let planned = book
        .chapters
        .iter()
        .map(|c| c.estimated_minutes)
        .chain(book.projects.iter().map(|p| p.estimated_minutes))
        .fold(0u32, u32::saturating_add);
    if planned > budget {
        errors.push(format!(
            "{LABEL}: book minutes ({planned}m) exceed timeBudget ({budget}m)"
        ));
    }

    errors
}

fn read_strict_json<T: serde::de::DeserializeOwned>(
    path: &Path,
    label: &str,
) -> Result<T, Vec<String>> {
    let raw = fs::read_to_string(path).map_err(|err| {
        vec![format!(
            "{label}: failed to read file at {}: {err}",
            path.display()
        )]
    })?;
    serde_json::from_str(&raw).map_err(|err| {
        vec![format!(
            "{label}:{}:{}: schema error: {err}",
            err.line(),
            err.column()
        )]
    })
}

/// Reads and validates `<course_dir>/book.json`. Does not inspect compiled chapters.
pub fn validate_blueprint_file(
    course_dir: &Path,
    expected_slug: &str,
) -> Result<BookBlueprint, Vec<String>> {
    let book: BookBlueprint = read_strict_json(&course_dir.join("book.json"), "book.json")?;
    let errors = validate_blueprint_semantics(&book, expected_slug);
    if errors.is_empty() {
        Ok(book)
    } else {
        Err(errors)
    }
}

/// Validates an in-memory `ChapterManifest` against its planned `BookChapter`
/// outline (without touching disk). Shared by chapter artifact validation,
/// static site export, and `.atelier` archive import.
pub fn validate_chapter_semantics(
    manifest: &ChapterManifest,
    book_slug: &str,
    chapter: &BookChapter,
) -> Vec<String> {
    let label = format!("chapters/{}/manifest.json", chapter.id);
    let mut errors = validate_nodes(
        &label,
        &manifest.nodes,
        &manifest.citations,
        &manifest.calibration_questions,
    );
    if manifest.version != "1.0" {
        errors.push(format!(
            "{label}: version must be \"1.0\" (got \"{}\")",
            manifest.version
        ));
    }
    if manifest.book_slug != book_slug {
        errors.push(format!("{label}: bookSlug must be \"{book_slug}\""));
    }
    if manifest.chapter_id != chapter.id {
        errors.push(format!("{label}: chapterId must be \"{}\"", chapter.id));
    }
    for node in &manifest.nodes {
        if node.id.contains("::") {
            errors.push(format!(
                "{label}: node id \"{}\" must not contain \"::\"",
                node.id
            ));
        }
    }
    for lesson in &chapter.lesson_outlines {
        match manifest.nodes.iter().find(|node| node.id == lesson.id) {
            None => errors.push(format!(
                "{label}: missing node for planned lesson \"{}\"",
                lesson.id
            )),
            Some(node) if node.pruned_by_time_budget => errors.push(format!(
                "{label}: planned lesson \"{}\" must not be pruned",
                lesson.id
            )),
            Some(_) => {}
        }
    }
    let active_minutes = manifest
        .nodes
        .iter()
        .filter(|node| !node.pruned_by_time_budget)
        .map(|node| node.estimated_minutes)
        .fold(0u32, u32::saturating_add);
    if active_minutes > chapter.estimated_minutes {
        errors.push(format!(
            "{label}: active chapter minutes ({active_minutes}m) exceed the planned {}m",
            chapter.estimated_minutes
        ));
    }
    errors
}

/// Validates `<course_dir>/chapters/<chapter.id>/` against its planned outline,
/// including `oxc` compilation of its widgets.
pub fn validate_chapter_artifacts(
    course_dir: &Path,
    book_slug: &str,
    chapter: &BookChapter,
) -> Result<ChapterManifest, Vec<String>> {
    if !is_valid_book_entity_id(&chapter.id) {
        return Err(vec![format!("Invalid chapter id \"{}\"", chapter.id)]);
    }
    let prefix = format!("chapters/{}/", chapter.id);
    let label = format!("{prefix}manifest.json");
    let chapter_dir = course_dir.join("chapters").join(&chapter.id);
    let manifest: ChapterManifest =
        read_strict_json(&chapter_dir.join("manifest.json"), &label)?;

    let mut errors = validate_chapter_semantics(&manifest, book_slug, chapter);
    errors.extend(validate_widgets(&chapter_dir, &prefix, &manifest.nodes));

    if errors.is_empty() {
        Ok(manifest)
    } else {
        Err(errors)
    }
}

/// Validates `$APPDATA/courses/<slug>/manifest.json` against the strict Rust
/// `CourseManifest` schema AND runs `oxc` (`compile_tsx_widget`) on every
/// referenced `.tsx` widget file in `widgets/`.
pub fn validate_course_artifacts(
    course_dir: &Path,
    expected_slug: &str,
) -> Result<CourseManifest, Vec<String>> {
    let manifest: CourseManifest =
        read_strict_json(&course_dir.join("manifest.json"), "manifest.json")?;

    let mut diagnostics = validate_manifest_semantics(&manifest, expected_slug);

    diagnostics.extend(validate_widgets(course_dir, "", &manifest.nodes));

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

    fn book_fixture_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace parent")
            .join("packages/schema/fixtures/retrieval-foundations")
    }

    #[test]
    fn validates_shared_book_fixture_with_compiled_chapter() {
        let dir = book_fixture_dir();
        let book = validate_blueprint_file(&dir, "retrieval-foundations")
            .unwrap_or_else(|errs| panic!("book fixture failed: {errs:?}"));
        assert_eq!(book.chapters.len(), 3);

        let chapter = validate_chapter_artifacts(&dir, "retrieval-foundations", &book.chapters[0])
            .unwrap_or_else(|errs| panic!("chapter fixture failed: {errs:?}"));
        assert!(book.chapters[0].is_covered_by(&chapter.nodes));
        assert!(!book.chapters[1].is_covered_by(&chapter.nodes));
    }

    #[test]
    fn reports_blueprint_and_chapter_rule_violations() {
        let dir = book_fixture_dir();
        let mut book = validate_blueprint_file(&dir, "retrieval-foundations").unwrap();

        let mut chapter = book.chapters[0].clone();
        chapter.lesson_outlines[0].id = "stemming".to_string();
        let errors = validate_chapter_artifacts(&dir, "retrieval-foundations", &chapter)
            .unwrap_err()
            .join("\n");
        assert!(errors.contains("missing node for planned lesson \"stemming\""));

        book.request.time_budget.days = 85;
        book.chapters[1].order = 7;
        book.chapters[0].prerequisites = vec!["ch-03-hybrid-ranking".to_string()];
        book.chapters[2].id = "../escape".to_string();
        book.projects[0].unlocks_after_chapter_id = "ch-99".to_string();
        let errors = validate_blueprint_semantics(&book, "retrieval-foundations").join("\n");
        assert!(errors.contains("between 1 and 84 (got 85)"));
        assert!(errors.contains("order must be 2 (got 7)"));
        assert!(errors.contains("\"ch-03-hybrid-ranking\" must be an earlier chapter"));
        assert!(errors.contains("\"../escape\" must be lowercase kebab-case"));
        assert!(errors.contains("unknown chapter \"ch-99\""));
    }

    #[test]
    fn validates_phase_b_book_blocks_and_reports_invalid_constraints() {
        let valid_json = serde_json::json!([
            {
                "kind": "worked-example",
                "title": "Two-Pointer Trace",
                "language": "python",
                "code": "lo, hi = 0, len(a) - 1",
                "steps": [
                    {
                        "title": "Init",
                        "explanation": "Set pointers",
                        "highlightLines": [1],
                        "annotations": { "1": "bounds" },
                        "stateRows": [{ "lo": "0", "hi": "5" }],
                        "callout": "Monotonic invariant"
                    }
                ]
            },
            {
                "kind": "exercise-set",
                "title": "RRF Drills",
                "exercises": [
                    {
                        "id": "rrf-core",
                        "difficulty": "core",
                        "runtime": "python-pyodide",
                        "prompt": "Compute RRF score",
                        "starterCode": "def rrf(ranks): return 0",
                        "visibleTests": [
                            {
                                "id": "t1",
                                "label": "Basic",
                                "kind": "py-eval",
                                "testCode": "assert rrf([1]) > 0"
                            }
                        ],
                        "hiddenTests": [],
                        "hintLadder": ["Sum 1/(60+r)"]
                    }
                ]
            },
            {
                "kind": "design-drill",
                "title": "Vector Index Sizing",
                "scenario": "Size 10M vectors",
                "estimator": {
                    "inputs": [
                        { "id": "chunks_m", "label": "Chunks", "default": 10, "min": 1, "max": 50, "step": 1 }
                    ],
                    "formulas": [
                        { "id": "ram_gb", "label": "RAM", "expression": "chunks_m * 2.5", "minExpected": 5, "maxExpected": 64 }
                    ]
                },
                "decisionCards": [
                    {
                        "id": "c1",
                        "prompt": "Quantization?",
                        "options": [
                            {
                                "id": "fp16",
                                "label": "FP16",
                                "tradeOffs": "Half RAM",
                                "failureModes": "Build pause",
                                "latencyImpact": "10ms",
                                "costImpact": "1 node",
                                "recommended": true
                            },
                            {
                                "id": "fp32",
                                "label": "FP32",
                                "tradeOffs": "Exact",
                                "failureModes": "OOM",
                                "latencyImpact": "15ms",
                                "costImpact": "2 nodes",
                                "recommended": false
                            }
                        ]
                    }
                ]
            }
        ]);

        let blocks: Vec<LessonBlock> =
            serde_json::from_value(valid_json).expect("deserialize valid Phase B blocks");
        let node = ConceptNode {
            id: "phase-b-node".to_string(),
            title: "Phase B Node".to_string(),
            day_index: 1,
            estimated_minutes: 20,
            prerequisites: vec![],
            pruned_by_time_budget: false,
            prune_reason: None,
            active_modes: vec![LearningModeId::Explorable],
            position: NodePosition { x: 0.0, y: 0.0 },
            blocks,
        };
        assert!(validate_nodes("test", &[node], &[], &[]).is_empty());

        // Now verify semantic rejections
        let bad_blocks: Vec<LessonBlock> = serde_json::from_value(serde_json::json!([
            {
                "kind": "worked-example",
                "title": "Empty",
                "steps": []
            },
            {
                "kind": "design-drill",
                "title": "Missing body",
                "scenario": "No estimator or cards",
                "decisionCards": []
            },
            {
                "kind": "design-drill",
                "title": "Bad bounds",
                "scenario": "Default out of range",
                "estimator": {
                    "inputs": [
                        { "id": "bad-id", "label": "X", "default": 100, "min": 1, "max": 10, "step": 1 }
                    ],
                    "formulas": [
                        { "id": "ok_id", "label": "Y", "expression": "1" }
                    ]
                },
                "decisionCards": []
            }
        ]))
        .expect("deserialize invalid Phase B blocks");
        let bad_node = ConceptNode {
            id: "bad-node".to_string(),
            title: "Bad Node".to_string(),
            day_index: 1,
            estimated_minutes: 15,
            prerequisites: vec![],
            pruned_by_time_budget: false,
            prune_reason: None,
            active_modes: vec![LearningModeId::Explorable],
            position: NodePosition { x: 0.0, y: 0.0 },
            blocks: bad_blocks,
        };
        let errs = validate_nodes("test", &[bad_node], &[], &[]).join("\n");
        assert!(errs.contains("worked-example must have at least 1 step"));
        assert!(errs.contains("must include an estimator or at least 1 decisionCard"));
        assert!(errs.contains("must be a valid identifier"));
        assert!(errs.contains("default must be within [min, max]"));
    }
    #[test]
    fn loads_legacy_mode_names_and_saves_current_ones() {
        let weights: HashMap<LearningModeId, f64> = serde_json::from_value(serde_json::json!({
            "ultralearning": 30, "make-it-stick": 50, "bloom-2sigma": 20
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&weights).unwrap(),
            serde_json::json!({
                "real-world-practice": 30.0, "active-recall": 50.0, "skip-what-you-know": 20.0
            })
        );

        let block: LessonBlock = serde_json::from_value(serde_json::json!({
            "kind": "feynman-challenger",
            "modeOrigin": "teach-back",
            "persona": "SRE",
            "openingChallenge": "Why?",
            "edgeCaseProbes": ["a", "b"],
            "rubricKeyPoints": ["a", "b"]
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&block).unwrap()["kind"],
            "teach-back-challenge"
        );
    }
}
