use super::{includes_project, recorded_portions, timer_gap, title_with_project};
use crate::{model::*, planner};
use chrono::{NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use rust_xlsxwriter::{Format, FormatAlign, Workbook, Worksheet, XlsxError};
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;

const HEADER: u32 = 3;
const FIRST_ROW: u32 = HEADER + 1;
const DAY_MS: f64 = 86_400_000.0;

pub fn workbook(
    state: &Workspace,
    date: &str,
    at: i64,
    text: Option<&str>,
    project: Option<&Project>,
) -> AppResult<Vec<u8>> {
    let (start, end) = planner::day_bounds(date, &state.meta.calendar)?;
    let zone = planner::zone(&state.meta.calendar)?;
    let result = if let Some(text) = text {
        edited_report(&title_with_project(date, project), text)
    } else {
        let preview = planner::current(state, at, "Daily report")?;
        daily_workbook(state, date, zone, start..at.min(end), at, &preview, project)
    };
    result
        .map_err(|error| AppError::new("export", format!("Could not create Excel report: {error}")))
}

fn date_time(at: i64, zone: Tz) -> NaiveDateTime {
    Utc.timestamp_millis_opt(at)
        .single()
        .unwrap_or_default()
        .with_timezone(&zone)
        .naive_local()
}

fn category_label(category: &str) -> &str {
    match category {
        "focus" => "Focus work",
        "support" => "Support",
        "hotfix" => "Hotfix",
        "meeting" => "Meeting",
        "recovery" => "Recovery",
        "break" => "Break",
        "running (provisional)" => "Running (provisional)",
        other => other,
    }
}

fn daily_workbook(
    state: &Workspace,
    date: &str,
    zone: Tz,
    period: Range<i64>,
    at: i64,
    preview: &Preview,
    project: Option<&Project>,
) -> Result<Vec<u8>, XlsxError> {
    let mut book = Workbook::new();
    let day_label = title_with_project(
        &format!("{date}  ·  {}", state.meta.calendar.timezone),
        project,
    );
    let duration = Format::new().set_num_format("[h]:mm:ss");
    let elapsed = duration.clone().set_align(FormatAlign::Center);
    let timestamp = Format::new().set_num_format("dd mmm hh:mm:ss");
    let due = Format::new().set_num_format("dd mmm yy hh:mm");
    let mut portions: Vec<_> =
        recorded_portions(state, period.start, period.end, project).collect();
    portions.sort_by_key(|p| p.start);
    let mut totals = BTreeMap::new();
    for p in &portions {
        *totals.entry(p.category()).or_insert(0_i64) += p.end - p.start;
    }
    let projects: HashMap<_, _> = state
        .projects
        .iter()
        .map(|p| (p.id.as_str(), p.name.as_str()))
        .collect();
    let summary = book.add_worksheet();
    heading(
        summary,
        "Summary",
        "Daily work report",
        &day_label,
        &[36, 30],
    )?;
    headers(summary, &["Category", "Recorded time"])?;
    let mut row = FIRST_ROW;
    for (category, millis) in &totals {
        summary.write_string(row, 0, category_label(category))?;
        summary.write_number_with_format(row, 1, *millis as f64 / DAY_MS, &duration)?;
        row += 1;
    }
    let total: i64 = totals.values().sum();
    summary.write_string_with_format(row, 0, "Total recorded", &Format::new().set_bold())?;
    summary.write_number_with_format(
        row,
        1,
        total as f64 / DAY_MS,
        &duration.clone().set_bold(),
    )?;
    summary.write_string(row + 2, 0, "Report cutoff")?;
    if period.end >= period.start {
        summary.write_datetime_with_format(row + 2, 1, date_time(period.end, zone), &timestamp)?;
    }
    if timer_gap(state, project) {
        summary.write_string(row + 3, 0, "Timer gap needs review")?;
    }

    let activity = book.add_worksheet();
    heading(
        activity,
        "Activity",
        "Recorded activity",
        &day_label,
        &[44, 22, 14, 20, 20, 14, 17],
    )?;
    headers(
        activity,
        &[
            "Activity", "Project", "Category", "Start", "End", "Duration", "Status",
        ],
    )?;
    let mut row = FIRST_ROW;
    for p in portions {
        let a = &p.segment.activity;
        let project = a
            .project_id
            .as_deref()
            .and_then(|id| projects.get(id))
            .copied()
            .unwrap_or_default();
        let status = match (p.segment.end, p.segment.status.as_str()) {
            (None, _) => "Provisional",
            (_, "confirmed") => "Confirmed",
            (_, "approximate") => "Approximate",
            (_, other) => other,
        };
        write_names(activity, row, &a.title, project)?;
        activity.write_string(row, 2, category_label(&a.category))?;
        activity.write_datetime_with_format(row, 3, date_time(p.start, zone), &timestamp)?;
        activity.write_datetime_with_format(row, 4, date_time(p.end, zone), &timestamp)?;
        activity.write_number_with_format(row, 5, (p.end - p.start) as f64 / DAY_MS, &elapsed)?;
        activity.write_string(row, 6, status)?;
        row += 1;
    }
    finish_table(activity, row, 6, "No recorded activity")?;

    let outlook = book.add_worksheet();
    heading(
        outlook,
        "Task outlook",
        "Current task outlook",
        &title_with_project(
            &format!(
                "Forecasts at export time  ·  {}",
                state.meta.calendar.timezone
            ),
            project,
        ),
        &[44, 22, 15, 20, 20, 20, 19],
    )?;
    headers(
        outlook,
        &[
            "Task",
            "Project",
            "Effort left",
            "Original due",
            "Agreed due",
            "Forecast finish",
            "Shift (work min)",
        ],
    )?;
    let forecasts: HashMap<_, _> = preview
        .forecasts
        .iter()
        .map(|f| (f.task_id.as_str(), f))
        .collect();
    let mut row = FIRST_ROW;
    for task in state.tasks.iter().filter(|t| {
        t.deleted_at.is_none()
            && t.status != "done"
            && includes_project(project, Some(&t.project_id))
    }) {
        let project = projects
            .get(task.project_id.as_str())
            .copied()
            .unwrap_or_default();
        let forecast = forecasts.get(task.id.as_str());
        let remaining = forecast
            .map(|f| f.remaining_seconds)
            .unwrap_or_else(|| planner::remaining(task, &state.segments, at));
        write_names(outlook, row, &task.title, project)?;
        outlook.write_number_with_format(row, 2, remaining as f64 / 86_400.0, &duration)?;
        for (column, time) in [
            (3, task.original_deadline),
            (4, task.deadline),
            (5, forecast.and_then(|f| f.finish)),
        ] {
            if let Some(time) = time {
                outlook.write_datetime_with_format(row, column, date_time(time, zone), &due)?;
            }
        }
        if let Some(f) = forecast {
            outlook.write_number_with_format(
                row,
                6,
                f.shift_seconds as f64 / 60.0,
                &Format::new().set_num_format("0.0"),
            )?;
        }
        row += 1;
    }
    finish_table(outlook, row, 6, "No unfinished tasks")?;
    book.save_to_buffer()
}

fn heading(
    sheet: &mut Worksheet,
    name: &str,
    title: &str,
    subtitle: &str,
    widths: &[u16],
) -> Result<(), XlsxError> {
    sheet.set_name(name)?.set_screen_gridlines(false);
    for (col, width) in widths.iter().enumerate() {
        sheet.set_column_width(col as u16, *width)?;
    }
    let title_format = Format::new()
        .set_bold()
        .set_font_size(16)
        .set_font_color("#19334D")
        .set_align(FormatAlign::VerticalCenter);
    let subtitle_format = Format::new().set_font_color("#52687B");
    sheet.set_row_height(0, 28)?;
    if widths.len() == 1 {
        sheet.write_string_with_format(0, 0, title, &title_format)?;
        sheet.write_string_with_format(1, 0, subtitle, &subtitle_format)?;
    } else {
        let last = widths.len() as u16 - 1;
        sheet.merge_range(0, 0, 0, last, title, &title_format)?;
        sheet.merge_range(1, 0, 1, last, subtitle, &subtitle_format)?;
    }
    Ok(())
}

fn headers(sheet: &mut Worksheet, labels: &[&str]) -> Result<(), XlsxError> {
    let band = Format::new()
        .set_background_color("#254763")
        .set_font_color("#FFFFFF")
        .set_bold()
        .set_align(FormatAlign::VerticalCenter);
    sheet.set_row_height(HEADER, 22)?;
    for (col, label) in labels.iter().enumerate() {
        sheet.write_string_with_format(HEADER, col as u16, *label, &band)?;
    }
    Ok(())
}

fn write_names(
    sheet: &mut Worksheet,
    row: u32,
    title: &str,
    project: &str,
) -> Result<(), XlsxError> {
    let wrap = Format::new().set_text_wrap();
    sheet.write_string_with_format(row, 0, title, &wrap)?;
    sheet.write_string_with_format(row, 1, project, &wrap)?;
    let lines = title
        .chars()
        .count()
        .div_ceil(39)
        .max(project.chars().count().div_ceil(18));
    sheet.set_row_height(row, (lines.clamp(1, 12) * 15) as f64)?;
    Ok(())
}

fn finish_table(
    sheet: &mut Worksheet,
    row: u32,
    last_column: u16,
    empty: &str,
) -> Result<(), XlsxError> {
    if row > FIRST_ROW {
        sheet.autofilter(HEADER, 0, row - 1, last_column)?;
    } else {
        sheet.write_string(FIRST_ROW, 0, empty)?;
    }
    sheet.set_freeze_panes(FIRST_ROW, 0)?;
    sheet.set_landscape().set_print_fit_to_pages(1, 0);
    sheet.set_repeat_rows(HEADER, HEADER)?;
    Ok(())
}

fn edited_report(subtitle: &str, text: &str) -> Result<Vec<u8>, XlsxError> {
    let mut book = Workbook::new();
    let sheet = book.add_worksheet();
    heading(sheet, "Report", "Daily work report", subtitle, &[110])?;
    let body = Format::new().set_text_wrap();
    let heading = body.clone().set_bold().set_font_color("#254763");
    let mut row = HEADER;
    for line in text.split('\n') {
        let mut remaining = line;
        loop {
            let (part, rest) = remaining.split_at(remaining.floor_char_boundary(480));
            let lines = part.chars().count().div_ceil(96).max(1);
            sheet.set_row_height(row, (16 * lines) as f64)?;
            let format = if part.starts_with('#') {
                &heading
            } else {
                &body
            };
            sheet.write_string_with_format(row, 0, part, format)?;
            row += 1;
            if rest.is_empty() {
                break;
            }
            remaining = rest;
        }
    }
    book.save_to_buffer()
}
