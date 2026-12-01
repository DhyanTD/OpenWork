use crate::{model::*, planner};
use chrono::{NaiveDate, TimeZone, Utc};
use std::collections::{BTreeMap, HashSet};

mod excel;

impl ReportFile {
    pub fn extension(&self) -> &'static str {
        match self {
            Self::Excel { .. } => "xlsx",
            Self::Markdown { .. } => "md",
        }
    }

    pub fn filename(&self, date: &str, project: Option<&Project>) -> AppResult<String> {
        let date = NaiveDate::parse_from_str(date, "%Y-%m-%d")
            .map_err(|_| AppError::new("validation", "Invalid report date"))?;
        let text = match self {
            Self::Excel { text } => text.as_deref(),
            Self::Markdown { text } => Some(text.as_str()),
        };
        if text.is_some_and(|text| text.len() > 1_000_000) {
            return Err(AppError::new(
                "validation",
                "Report exceeds the export limit",
            ));
        }
        let project_suffix = project.map_or_else(String::new, |project| {
            let slug: String = project
                .name
                .split(|character: char| !character.is_alphanumeric())
                .filter(|word| !word.is_empty())
                .collect::<Vec<_>>()
                .join("-")
                .chars()
                .take(40)
                .collect();
            let slug = slug.trim_end_matches('-');
            let label = if slug.is_empty() { "project" } else { slug };
            format!("-{}", label.to_ascii_lowercase())
        });
        Ok(format!(
            "open-work-report-{date}{project_suffix}.{}",
            self.extension()
        ))
    }
}

pub fn download(
    state: &Workspace,
    date: &str,
    at: i64,
    file: ReportFile,
    project: Option<&Project>,
) -> AppResult<ReportDownload> {
    let name = file.filename(date, project)?;
    let bytes = match file {
        ReportFile::Excel { text } => excel::workbook(state, date, at, text.as_deref(), project)?,
        ReportFile::Markdown { text } => text.into_bytes(),
    };
    Ok(ReportDownload { name, bytes })
}

pub fn resolve_project<'a>(
    state: &'a Workspace,
    project_id: Option<&str>,
) -> AppResult<Option<&'a Project>> {
    project_id
        .map(|id| {
            state
                .projects
                .iter()
                .find(|project| project.id == id)
                .ok_or_else(|| AppError::new("validation", "Report project no longer exists"))
        })
        .transpose()
}

fn includes_project(project: Option<&Project>, project_id: Option<&str>) -> bool {
    project.is_none_or(|project| project_id == Some(project.id.as_str()))
}

fn title_with_project(title: &str, project: Option<&Project>) -> String {
    match project {
        Some(project) => format!("{title} · {}", project.name),
        None => title.into(),
    }
}

fn timer_gap(state: &Workspace, project: Option<&Project>) -> bool {
    state.meta.recovery_required
        && (project.is_none()
            || crate::actions::active(state)
                .is_some_and(|s| includes_project(project, s.activity.project_id.as_deref())))
}

#[cfg(any(feature = "desktop", test))]
pub(crate) fn save_file(
    mut path: std::path::PathBuf,
    extension: &str,
    bytes: &[u8],
) -> AppResult<std::path::PathBuf> {
    use std::io::Write;

    let has_extension = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case(extension));
    if !has_extension {
        path.as_mut_os_string().push(format!(".{extension}"));
    }
    let directory = path
        .parent()
        .ok_or_else(|| AppError::new("filesystem", "Choose a folder for the report"))?;
    let mut staged = tempfile::NamedTempFile::new_in(directory)?;
    staged.write_all(bytes)?;
    if has_extension {
        staged.persist(&path).map_err(|err| err.error)?;
    } else {
        // The picker checked the typed name, so only that exact path may be replaced.
        staged.persist_noclobber(&path).map_err(|err| {
            if err.error.kind() == std::io::ErrorKind::AlreadyExists {
                AppError::new(
                    "filesystem",
                    format!("A .{extension} file already has that name. Select it to confirm replacement or choose a new name."),
                )
            } else {
                err.error.into()
            }
        })?;
    }
    Ok(path)
}

struct RecordedPortion<'a> {
    segment: &'a Segment,
    start: i64,
    end: i64,
}

impl<'a> RecordedPortion<'a> {
    fn category(&self) -> &'a str {
        if self.segment.end.is_none() {
            "running (provisional)"
        } else {
            &self.segment.activity.category
        }
    }
}

fn recorded_portions<'a>(
    state: &'a Workspace,
    start: i64,
    cutoff: i64,
    project: Option<&'a Project>,
) -> impl Iterator<Item = RecordedPortion<'a>> {
    let open_end = if state.meta.recovery_required {
        state.meta.heartbeat.min(cutoff)
    } else {
        cutoff
    };
    state.segments.iter().filter_map(move |s| {
        let from = s.start.max(start);
        let end = s.end.unwrap_or(open_end).min(cutoff);
        (!s.superseded && from < end && includes_project(project, s.activity.project_id.as_deref()))
            .then_some(RecordedPortion {
                segment: s,
                start: from,
                end,
            })
    })
}

pub fn report(state: &Workspace, date: &str, at: i64) -> AppResult<Report> {
    scoped_report(state, date, at, None)
}

pub fn scoped_report(
    state: &Workspace,
    date: &str,
    at: i64,
    project: Option<&Project>,
) -> AppResult<Report> {
    let (start, end) = planner::day_bounds(date, &state.meta.calendar)?;
    let cutoff = at.min(end);
    let tz = planner::zone(&state.meta.calendar)?;
    let mut totals: BTreeMap<&str, i64> = BTreeMap::new();
    let mut entries = vec![];
    for portion in recorded_portions(state, start, cutoff, project) {
        let s = portion.segment;
        let millis = portion.end - portion.start;
        let seconds = millis / 1000;
        *totals.entry(portion.category()).or_default() += millis;
        let time = Utc
            .timestamp_millis_opt(portion.start)
            .single()
            .unwrap_or_default()
            .with_timezone(&tz)
            .format("%H:%M")
            .to_string();
        entries.push(format!(
            "- {} · {} · {} min{}",
            time,
            s.activity.title,
            if seconds < 60 {
                "<1".into()
            } else {
                (seconds / 60).to_string()
            },
            if s.status == "approximate" {
                " (approximate)"
            } else {
                ""
            }
        ));
    }
    let totals: Vec<Total> = totals
        .into_iter()
        .map(|(category, millis)| Total {
            category: category.into(),
            seconds: millis / 1000,
        })
        .collect();
    let mut text = format!(
        "# {}\n\nTimezone: {}. Actual work through {}.\n\n## Time recorded\n",
        title_with_project(&format!("Work report · {date}"), project),
        state.meta.calendar.timezone,
        Utc.timestamp_millis_opt(cutoff)
            .single()
            .unwrap_or_default()
            .with_timezone(&tz)
            .format("%H:%M")
    );
    for t in &totals {
        text.push_str(&format!("- {}: {} min\n", t.category, t.seconds / 60));
    }
    text.push_str("\n## Work and interruptions\n");
    text.push_str(&entries.join("\n"));
    text.push_str("\n\n## Current task outlook\nForecasts use the current estimates and calendar, not a historical reconstruction.\n\n| Task | Remaining | Original deadline | Agreed deadline | Forecast | Shift (working) |\n| --- | --- | --- | --- | --- | --- |\n");
    let preview = planner::current(state, at, "Daily report")?;
    let fmt = |v: Option<i64>| {
        v.map(|v| {
            Utc.timestamp_millis_opt(v)
                .single()
                .unwrap_or_default()
                .with_timezone(&tz)
                .format("%d %b %H:%M")
                .to_string()
        })
        .unwrap_or_else(|| "—".into())
    };
    for task in state
        .tasks
        .iter()
        .filter(|t| t.deleted_at.is_none() && includes_project(project, Some(&t.project_id)))
    {
        let f = preview.forecasts.iter().find(|f| f.task_id == task.id);
        text.push_str(&format!(
            "| {} | {} min | {} | {} | {} | {} min |\n",
            task.title.replace('|', "/"),
            f.map(|f| f.remaining_seconds / 60)
                .unwrap_or_else(|| planner::remaining(task, &state.segments, at) / 60),
            fmt(task.original_deadline),
            fmt(task.deadline),
            fmt(f.and_then(|f| f.finish)),
            f.map(|f| f.shift_seconds / 60).unwrap_or(0)
        ));
    }
    let project_segments = project.map(|project| {
        state
            .segments
            .iter()
            .filter(|s| includes_project(Some(project), s.activity.project_id.as_deref()))
            .map(|s| s.id.as_str())
            .collect::<HashSet<_>>()
    });
    let unresolved = state
        .allocations
        .iter()
        .filter(|a| {
            a.state != "submitted"
                && a.state != "user_reconciled"
                && project_segments.as_ref().is_none_or(|segments| {
                    a.segment_ids
                        .iter()
                        .any(|id| segments.contains(id.as_str()))
                })
        })
        .count();
    text.push_str(&format!("\n## Review\n- {} time-log allocations are pending or need review.\n- Timer gap review: {}.\n- Unrecorded gaps have not been classified as work.\n\n## Next steps\nEdit this section before sharing.\n",unresolved,if timer_gap(state, project){"required"}else{"none"}));
    Ok(Report {
        id: id(),
        date: date.into(),
        project_id: project.map(|project| project.id.clone()),
        timezone: state.meta.calendar.timezone.clone(),
        cutoff,
        text,
        totals,
        version: state.meta.version,
    })
}
pub fn csv_cell(value: &str) -> String {
    let safe = if value.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{value}")
    } else {
        value.into()
    };
    format!("\"{}\"", safe.replace('"', "\"\""))
}
pub fn csv(state: &Workspace, date: &str, at: i64) -> AppResult<String> {
    let (start, end) = planner::day_bounds(date, &state.meta.calendar)?;
    let mut out = String::from("id,title,category,start_utc,end_utc,seconds,status\n");
    for s in state.segments.iter().filter(|s| {
        !s.superseded && s.end.is_some() && s.start < end && s.end.unwrap_or(at) > start
    }) {
        let finish = s.end.unwrap_or(at).min(end);
        let from = s.start.max(start);
        out.push_str(&format!(
            "{},{},{},{},{},{},{}\n",
            csv_cell(&s.id),
            csv_cell(&s.activity.title),
            csv_cell(&s.activity.category),
            csv_cell(
                &Utc.timestamp_millis_opt(from)
                    .single()
                    .unwrap_or_default()
                    .to_rfc3339()
            ),
            csv_cell(
                &Utc.timestamp_millis_opt(finish)
                    .single()
                    .unwrap_or_default()
                    .to_rfc3339()
            ),
            (finish - from).max(0) / 1000,
            csv_cell(&s.status)
        ));
    }
    Ok(out)
}

#[cfg(test)]
mod save_tests {
    use super::*;
    use std::fs;

    #[test]
    fn saves_to_the_chosen_folder_and_preserves_unconfirmed_existing_files() {
        let folder = tempfile::tempdir().unwrap();
        let name = folder.path().join("Daily update");
        let workbook = folder.path().join("Daily update.xlsx");
        assert_eq!(save_file(name.clone(), "xlsx", b"first").unwrap(), workbook);
        assert!(save_file(name, "xlsx", b"second").is_err());
        assert_eq!(fs::read(&workbook).unwrap(), b"first");

        assert_eq!(
            save_file(workbook.clone(), "xlsx", b"replacement").unwrap(),
            workbook
        );
        assert_eq!(fs::read(workbook).unwrap(), b"replacement");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
