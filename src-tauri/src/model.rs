use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub color: String,
    pub archived: bool,
    #[serde(default)]
    pub hours: Option<WorkHours>,
    #[serde(default)]
    pub last_archived_at: Option<i64>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct WorkHours {
    pub workdays: Vec<u32>,
    pub start_minute: u32,
    pub end_minute: u32,
    pub holidays: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default, TS)]
#[serde(rename_all = "snake_case")]
pub enum TimerMode {
    #[default]
    Manual,
    Deadline,
    Planned,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub original_seconds: i64,
    pub estimate_seconds: i64,
    pub estimate_at: i64,
    pub low_seconds: Option<i64>,
    pub high_seconds: Option<i64>,
    pub original_deadline: Option<i64>,
    pub deadline: Option<i64>,
    // Generated due times and older tasks have no confirmed warning.
    #[serde(default)]
    pub warn_if_overdue: bool,
    #[serde(default)]
    pub timer_mode: TimerMode,
    #[serde(default)]
    pub auto_start: bool,
    #[serde(default)]
    pub auto_start_at: Option<i64>,
    #[serde(default)]
    pub planned_start: Option<i64>,
    #[serde(default)]
    pub later: bool,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub settled_at: Option<i64>,
    #[serde(default)]
    pub deleted_at: Option<i64>,
    pub priority: String,
    pub status: String,
    pub order: i64,
    pub version: u64,
    pub external: Option<ExternalTask>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub zoho_create: Option<ZohoCreate>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct ZohoCreate {
    pub connection_id: String,
    pub tasklist: String,
    pub title: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct ExternalTask {
    pub connection_id: String,
    pub task_id: String,
    #[serde(default)]
    pub key: Option<String>,
    pub due_date: Option<String>,
    pub status: Option<String>,
    pub fetched_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub published: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub zoho_synced: Option<Box<ZohoTaskFields>>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct ZohoTaskFields {
    pub name: String,
    pub description: String,
    pub priority: String,
}

impl From<&Task> for ZohoTaskFields {
    fn from(task: &Task) -> Self {
        Self {
            name: task.title.clone(),
            description: task.description.clone(),
            priority: task.priority.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct ZohoTaskChange {
    pub field: String,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
pub struct ZohoTimeSummary {
    pub pending_millis: i64,
    pub needs_review: bool,
    pub uploaded: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoTask {
    pub id: String,
    pub key: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub priority: Option<String>,
    pub status: Option<String>,
    pub status_id: Option<String>,
    pub tasklist_id: Option<String>,
    pub closed: bool,
    pub due_date: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoTaskList {
    pub tasks: Vec<ZohoTask>,
    pub project_name: Option<String>,
    pub fetched_at: i64,
}
impl Task {
    pub fn plannable(&self) -> bool {
        self.deleted_at.is_none()
            && self.settled_at.is_none()
            && ["open", "in_progress"].contains(&self.status.as_str())
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TaskSchedule {
    Backlog,
    Start {
        at: i64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        extend_hours: Option<bool>,
    },
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub start: i64,
    pub end: i64,
    pub archived: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct PlannedBreak {
    pub id: String,
    pub title: String,
    pub break_type: String,
    pub preferred_start: i64,
    pub start: i64,
    pub end: i64,
    pub mode: String,
    pub archived: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TimelineEdit {
    Break {
        entry: PlannedBreak,
    },
    TaskSchedule {
        task_id: String,
        start: Option<i64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        move_to_day: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        remaining_seconds: Option<i64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        later: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        exact: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        extend_hours: Option<bool>,
    },
    MoveRemaining {
        reservation_id: String,
        start: i64,
        remainder_id: String,
    },
    TaskTime {
        original: Block,
        block: Block,
        revise_estimate: bool,
        split: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        extend_hours: Option<bool>,
    },
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct DeadlineOption {
    pub task_id: String,
    pub before: i64,
    pub after: i64,
    #[serde(default)]
    pub blocks_auto_start: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineSnapshot {
    pub plan: Vec<Block>,
    pub breaks: Vec<PlannedBreak>,
    pub tasks: Vec<Task>,
    pub version: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Activity {
    pub task_id: Option<String>,
    pub project_id: Option<String>,
    pub title: String,
    pub category: String,
    pub notes: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub manual_stop: Option<bool>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Segment {
    pub id: String,
    pub activity: Activity,
    pub start: i64,
    pub end: Option<i64>,
    pub timezone: String,
    pub interruption_id: Option<String>,
    pub status: String,
    pub source: String,
    pub supersedes: Option<String>,
    pub superseded: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Interruption {
    pub id: String,
    pub title: String,
    pub reason: String,
    pub requester: String,
    pub displaced_task_id: Option<String>,
    pub parent_id: Option<String>,
    pub estimated_seconds: i64,
    pub start: i64,
    pub end: Option<i64>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Calendar {
    pub timezone: String,
    pub accepted: bool,
    pub workdays: Vec<u32>,
    pub start_minute: u32,
    pub end_minute: u32,
    pub break_start: u32,
    pub break_end: u32,
    pub holidays: Vec<String>,
    pub version: u64,
}
impl Default for Calendar {
    fn default() -> Self {
        Self {
            timezone: "Asia/Kolkata".into(),
            accepted: false,
            workdays: vec![1, 2, 3, 4, 5],
            start_minute: 540,
            end_minute: 1080,
            break_start: 0,
            break_end: 0,
            holidays: vec![],
            version: 0,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Block {
    pub id: String,
    pub task_id: String,
    pub start: i64,
    pub end: i64,
    pub pinned: bool,
    #[serde(default)]
    pub manual: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Forecast {
    pub task_id: String,
    pub finish: Option<i64>,
    pub remaining_seconds: i64,
    pub late_seconds: i64,
    pub shift_seconds: i64,
    pub low_finish: Option<i64>,
    pub high_finish: Option<i64>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Impact {
    pub id: String,
    pub task_id: String,
    pub before: i64,
    pub after: i64,
    pub work_seconds: i64,
    pub wall_seconds: i64,
    pub reason: String,
    pub at: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Audit {
    pub id: String,
    pub sequence: u64,
    pub at: i64,
    pub kind: String,
    pub reason: String,
    pub before: String,
    pub after: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Report {
    pub id: String,
    pub date: String,
    #[serde(default)]
    pub project_id: Option<String>,
    pub timezone: String,
    pub cutoff: i64,
    pub text: String,
    pub totals: Vec<Total>,
    pub version: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Total {
    pub category: String,
    pub seconds: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Connection {
    pub id: String,
    pub portal: String,
    pub project: String,
    pub account: String,
    pub retired: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub direct_zoho: Option<DirectZoho>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct DirectZoho {
    pub account_id: String,
    pub project_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoAccount {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub session_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoName {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoLogin {
    pub id: String,
    pub code: String,
    pub url: String,
    pub poll_ms: u64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ZohoCommand {
    Account,
    Begin {
        broker: String,
        remember: bool,
    },
    Poll {
        id: String,
    },
    OpenVerification {
        id: String,
    },
    Cancel {
        id: String,
    },
    Portals,
    Projects {
        portal: String,
    },
    SelectProject {
        portal: String,
        project: String,
    },
    TaskLists {
        connection_id: String,
        #[serde(default)]
        #[ts(optional)]
        include_closed: Option<bool>,
    },
    TaskStatuses {
        connection_id: String,
    },
    SetTaskStatus {
        connection_id: String,
        task_id: String,
        status_id: String,
    },
    TaskTime {
        task_id: String,
    },
    TaskTimeSummary,
    TaskChanges {
        task_id: String,
    },
    UpdateTaskDetails {
        task_id: String,
        version: u64,
        changes: Vec<ZohoTaskChange>,
    },
    UploadTaskTime {
        task_id: String,
        date: String,
        segment_ids: Vec<String>,
        minutes: i64,
        billing: String,
        #[serde(default)]
        #[ts(optional)]
        general: Option<ZohoGeneralTime>,
    },
    PublishTask {
        task_id: String,
        version: u64,
        connection_id: String,
        tasklist: String,
    },
    ReviewTaskPublication {
        task_id: String,
        remote_id: Option<String>,
    },
    Disconnect,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Allocation {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub source_task_id: Option<String>,
    pub connection_id: String,
    pub segment_ids: Vec<String>,
    #[serde(default)]
    pub portions: Vec<Portion>,
    pub target: String,
    pub general: bool,
    pub date: String,
    pub billing: String,
    pub notes: String,
    pub seconds: i64,
    pub minutes: i64,
    pub state: String,
    pub local_id: Option<String>,
    pub zoho_id: Option<String>,
    pub error: Option<String>,
    pub payload_hash: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct Portion {
    pub segment_id: String,
    pub start: i64,
    pub end: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct AllocationPreview {
    pub portions: Vec<Portion>,
    pub seconds: i64,
    pub minutes: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoGeneralTime {
    pub connection_id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ZohoTimeDay {
    pub date: String,
    pub segment_ids: Vec<String>,
    pub millis: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq, TS)]
pub struct Meta {
    pub version: u64,
    pub calendar: Calendar,
    pub resume_stack: Vec<Activity>,
    #[serde(default)]
    pub paused_task_ids: Vec<String>,
    #[serde(default)]
    pub paused_break_ids: Vec<String>,
    pub heartbeat: i64,
    pub recovery_required: bool,
    pub plan: Vec<Block>,
    pub baseline: Vec<Forecast>,
    #[serde(default)]
    pub baseline_blocks: Vec<Block>,
    pub baseline_calendar: Option<Calendar>,
    #[serde(default)]
    pub baseline_project_calendars: std::collections::BTreeMap<String, Calendar>,
    pub checkpoint: Vec<Forecast>,
}
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq, TS)]
pub struct Workspace {
    pub meta: Meta,
    pub projects: Vec<Project>,
    pub tasks: Vec<Task>,
    pub segments: Vec<std::sync::Arc<Segment>>,
    pub interruptions: Vec<Interruption>,
    pub impacts: Vec<std::sync::Arc<Impact>>,
    pub audit: Vec<std::sync::Arc<Audit>>,
    pub reports: Vec<std::sync::Arc<Report>>,
    pub connections: Vec<Connection>,
    pub allocations: Vec<Allocation>,
    #[serde(default)]
    pub events: Vec<CalendarEvent>,
    #[serde(default)]
    pub breaks: Vec<PlannedBreak>,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct Preview {
    pub version: u64,
    pub anchor: i64,
    pub blocks: Vec<Block>,
    pub forecasts: Vec<Forecast>,
    pub conflicts: Vec<String>,
    pub warnings: Vec<String>,
    pub reason: String,
    pub breaks: Vec<PlannedBreak>,
    pub edit: Option<TimelineEdit>,
    pub task_changes: Vec<Task>,
    pub deadline_options: Vec<DeadlineOption>,
    #[serde(default)]
    pub offer_hours_extension: bool,
    #[serde(default)]
    pub outside_hours: Option<OutsideHours>,
    #[serde(default)]
    pub forecast_changes: Option<Vec<String>>,
}
// Closed effective task work only. Today's subtotal uses the workspace day
// containing "now", independent of the date selected on the board.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct TaskTime {
    pub confirmed_millis: i64,
    pub approximate_millis: i64,
    pub today_millis: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct Snapshot {
    pub state: Workspace,
    pub now: i64,
    pub today_start: i64,
    pub view_start: i64,
    pub view_end: i64,
    pub active: Option<Segment>,
    pub interrupted_break_ids: Vec<String>,
    pub task_times: std::collections::BTreeMap<String, TaskTime>,
    pub forecast: Preview,
    pub sqlite_version: String,
    pub data_path: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct AppError {
    pub code: String,
    pub message: String,
}
impl AppError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}
pub type AppResult<T> = Result<T, AppError>;
impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        Self::new("persistence", e.to_string())
    }
}
impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        Self::new("validation", e.to_string())
    }
}
impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        Self::new("filesystem", e.to_string())
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Action {
    EditInterruption {
        id: String,
        reason: String,
        requester: String,
        estimated_seconds: i64,
    },
    ImportTask {
        project_id: String,
        title: String,
        estimate_seconds: i64,
        external: ExternalTask,
    },
    SaveEvent {
        id: Option<String>,
        title: String,
        start: i64,
        end: i64,
        archived: bool,
        reason: String,
    },
    CreateProject {
        name: String,
        color: String,
    },
    SaveProject {
        project: Project,
        replan: bool,
        reason: String,
        anchor: i64,
    },
    CreateTask {
        #[serde(default)]
        #[ts(optional)]
        auto_start: Option<bool>,
        project_id: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        description: Option<String>,
        estimate_seconds: i64,
        deadline: Option<i64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        warn_if_overdue: Option<bool>,
        priority: String,
        #[serde(default)]
        #[ts(optional)]
        timer_mode: Option<TimerMode>,
        #[serde(default)]
        #[ts(optional)]
        planned_start: Option<i64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        extend_hours: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        external: Option<ExternalTask>,
    },
    EditTask {
        #[serde(default)]
        #[ts(optional)]
        auto_start: Option<bool>,
        id: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        description: Option<String>,
        estimate_seconds: i64,
        low_seconds: Option<i64>,
        high_seconds: Option<i64>,
        deadline: Option<i64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        warn_if_overdue: Option<bool>,
        status: String,
        reason: String,
        #[serde(default)]
        #[ts(optional)]
        timer_mode: Option<TimerMode>,
        #[serde(default)]
        #[ts(optional)]
        priority: Option<String>,
        #[serde(default)]
        #[ts(optional)]
        schedule: Option<TaskSchedule>,
    },
    SetTaskLater {
        task_id: String,
        later: bool,
    },
    UpdateTask {
        id: String,
        #[serde(default)]
        #[ts(optional)]
        status: Option<String>,
        #[serde(default)]
        #[ts(optional)]
        priority: Option<String>,
        #[serde(default)]
        #[ts(optional)]
        deleted: Option<bool>,
        reason: String,
    },
    Start {
        activity: Activity,
    },
    PauseTask {
        segment_id: String,
    },
    ResumeTask {
        task_id: String,
    },
    ResumeTaskManually {
        task_id: String,
    },
    StartBreak {
        id: String,
    },
    PauseBreak {
        id: String,
    },
    EndPausedBreak {
        id: String,
    },
    Interrupt {
        title: String,
        category: String,
        reason: String,
        requester: String,
        estimated_seconds: i64,
        task_id: Option<String>,
    },
    Finish {
        resume: bool,
        recovery: bool,
    },
    Stop,
    StopAtDeadline,
    ResolveGap {
        mode: String,
    },
    Manual {
        activity: Activity,
        start: i64,
        end: i64,
        approximate: bool,
        replace_overlaps: bool,
        reason: String,
    },
    TrimTaskTime {
        task_id: String,
        start: i64,
        recorded_end: i64,
        end: i64,
    },
    CorrectSegment {
        id: String,
        activity: Activity,
        start: i64,
        end: i64,
        approximate: bool,
        reason: String,
    },
    SaveCalendar {
        calendar: Calendar,
    },
    ApplyPlan {
        blocks: Vec<Block>,
        anchor: i64,
        reason: String,
        #[serde(default)]
        #[ts(optional)]
        extend_deadlines: Option<Vec<String>>,
    },
    ApplyTimeline {
        edit: TimelineEdit,
        anchor: i64,
        extend_deadlines: Vec<String>,
        reason: String,
    },
    UndoPlan {
        audit_id: String,
    },
    UndoTaskMove {
        task_id: String,
        source_day: String,
    },
    SaveReport {
        report: Report,
    },
    Demo,
    RetireConnection {
        id: String,
    },
    PrepareExport {
        connection_id: String,
        segment_ids: Vec<String>,
        target: String,
        general: bool,
        date: String,
        billing: String,
        notes: String,
    },
    Reconcile {
        id: String,
        zoho_id: Option<String>,
        #[serde(default)]
        confirmed_absent: bool,
        reason: String,
    },
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TaskTimingChange {
    Effort { seconds: i64 },
    Deadline { value: String },
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct OutsideHours {
    pub start: i64,
    pub finish: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct TaskTiming {
    pub outside_hours: Option<OutsideHours>,
    pub from: i64,
    pub deadline: String,
    pub remaining_seconds: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "format", rename_all = "snake_case")]
pub enum ReportFile {
    Excel { text: Option<String> },
    Markdown { text: String },
}
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ReportDownload {
    pub name: String,
    pub bytes: Vec<u8>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct TaskImage {
    pub name: String,
    pub media_type: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct Profile {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ProfileList {
    pub active_id: String,
    pub items: Vec<Profile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProfileCommand {
    List,
    Create { name: String },
    Rename { id: String, name: String },
    Switch { id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Request {
    Profiles {
        command: ProfileCommand,
    },
    PreviewProject {
        project: Project,
        replan: bool,
        reason: String,
    },
    SuggestTaskStart {
        date: String,
        project_id: String,
    },
    TaskTiming {
        start: Option<String>,
        change: TaskTimingChange,
        #[ts(optional)]
        project_id: Option<String>,
        #[ts(optional)]
        task_id: Option<String>,
    },
    ExportReport {
        date: String,
        file: ReportFile,
        #[serde(default)]
        #[ts(optional)]
        project_id: Option<String>,
    },
    ExportPreview {
        date: String,
        segment_ids: Vec<String>,
    },
    Snapshot {
        date: String,
    },
    Execute {
        operation: String,
        expected: u64,
        action: Action,
        #[serde(default)]
        #[ts(optional)]
        images: Option<Vec<TaskImage>>,
    },
    TaskImages {
        task_id: String,
    },
    Preview {
        anchor: i64,
        blocks: Vec<Block>,
        reason: String,
    },
    PreviewTimeline {
        edit: TimelineEdit,
    },
    ScheduleTask {
        task_id: String,
        start: i64,
    },
    Report {
        date: String,
        #[serde(default)]
        #[ts(optional)]
        project_id: Option<String>,
    },
    LocalInstant {
        value: String,
    },
    Heartbeat,
    Backup,
    Restore {
        path: String,
    },
    Export {
        format: String,
        date: String,
    },
    Zoho {
        command: ZohoCommand,
    },
    Integration {
        connection_id: String,
        operation: String,
        allocation_ids: Vec<String>,
    },
}
#[derive(Debug, Clone, Serialize, Deserialize, Default, TS)]
pub struct Reply {
    pub profiles: Option<ProfileList>,
    pub created_task_id: Option<String>,
    pub zoho_tasks: Option<ZohoTaskList>,
    pub zoho_account: Option<ZohoAccount>,
    pub zoho_login: Option<ZohoLogin>,
    pub zoho_choices: Option<Vec<ZohoName>>,
    pub zoho_project: Option<Connection>,
    pub zoho_time: Option<Vec<ZohoTimeDay>>,
    pub zoho_time_summary: Option<std::collections::BTreeMap<String, ZohoTimeSummary>>,
    pub zoho_task_changes: Option<Vec<ZohoTaskChange>>,
    pub task_timing: Option<TaskTiming>,
    pub outside_hours_start: Option<String>,
    pub allocation_preview: Option<AllocationPreview>,
    pub snapshot: Option<Snapshot>,
    pub preview: Option<Preview>,
    pub report: Option<Report>,
    pub report_download: Option<ReportDownload>,
    pub task_images: Option<Vec<TaskImage>>,
    pub artifact: Option<String>,
    pub output: Option<String>,
    pub error: Option<AppError>,
}
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
pub fn text(value: &str, name: &str) -> AppResult<()> {
    if value.trim().is_empty() || value.len() > 10_000 {
        Err(AppError::new(
            "validation",
            format!("{name} is required and must be under 10,000 characters"),
        ))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod bindings {
    use super::*;
    #[test]
    fn generate_contracts() {
        let declarations = vec![
            TimerMode::decl(),
            Project::decl(),
            WorkHours::decl(),
            Task::decl(),
            TaskSchedule::decl(),
            ExternalTask::decl(),
            ZohoCreate::decl(),
            ZohoTaskFields::decl(),
            ZohoTaskChange::decl(),
            ZohoTimeSummary::decl(),
            ZohoTask::decl(),
            ZohoTaskList::decl(),
            CalendarEvent::decl(),
            PlannedBreak::decl(),
            TimelineEdit::decl(),
            DeadlineOption::decl(),
            Activity::decl(),
            Segment::decl(),
            Interruption::decl(),
            Calendar::decl(),
            Block::decl(),
            Forecast::decl(),
            Impact::decl(),
            Audit::decl(),
            Report::decl(),
            Total::decl(),
            Connection::decl(),
            DirectZoho::decl(),
            ZohoAccount::decl(),
            ZohoName::decl(),
            ZohoLogin::decl(),
            ZohoCommand::decl(),
            ZohoTimeDay::decl(),
            ZohoGeneralTime::decl(),
            Allocation::decl(),
            Portion::decl(),
            AllocationPreview::decl(),
            Meta::decl(),
            Workspace::decl(),
            Preview::decl(),
            TaskTime::decl(),
            Snapshot::decl(),
            AppError::decl(),
            Action::decl(),
            TaskTimingChange::decl(),
            OutsideHours::decl(),
            TaskTiming::decl(),
            ReportFile::decl(),
            ReportDownload::decl(),
            TaskImage::decl(),
            Profile::decl(),
            ProfileList::decl(),
            ProfileCommand::decl(),
            Request::decl(),
            Reply::decl(),
        ];
        let output = declarations
            .into_iter()
            .map(|s| format!("export {}\n", s.replace("bigint", "number")))
            .collect::<String>();
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/contracts.ts");
        std::fs::write(
            path,
            format!("// Generated from Rust. Run pnpm core:test after changing DTOs.\n{output}"),
        )
        .unwrap();
    }
}
