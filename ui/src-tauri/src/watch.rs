//! Polls the service's live state for the tray and the notifications.

use std::collections::HashMap;

use crate::api::{Meeting, Snapshot};

#[derive(Debug, PartialEq, Eq)]
pub enum Change {
    RecordingStarted(Option<i64>),
    RecordingStopped(Option<i64>),
    /// A job left the queue: it finished or failed.
    JobEnded {
        job_id: i64,
        meeting_id: i64,
    },
}

pub fn changes(prev: &Snapshot, next: &Snapshot) -> Vec<Change> {
    let mut out = Vec::new();
    match (prev.recording.active, next.recording.active) {
        (false, true) => out.push(Change::RecordingStarted(next.recording.meeting_id)),
        (true, false) => out.push(Change::RecordingStopped(prev.recording.meeting_id)),
        _ => {}
    }
    let still: HashMap<i64, i64> = next.jobs.iter().map(|j| (j.id, j.meeting_id)).collect();
    for job in &prev.jobs {
        if !still.contains_key(&job.id) {
            out.push(Change::JobEnded {
                job_id: job.id,
                meeting_id: job.meeting_id,
            });
        }
    }
    out
}

/// Title and body of a notification. Only the meeting title is shown, never its content.
pub fn notice(change: &Change, meeting: Option<&Meeting>) -> Option<(String, String)> {
    let title = meeting
        .map(|m| m.title.clone())
        .unwrap_or_else(|| "Meeting".into());
    match change {
        Change::RecordingStarted(_) => Some(("Recording started".into(), title)),
        Change::RecordingStopped(_) => Some(("Recording stopped".into(), title)),
        Change::JobEnded { job_id, .. } => {
            let job = meeting?.job.as_ref().filter(|j| j.id == *job_id)?;
            let heading = match (job.kind.as_str(), job.state.as_str()) {
                ("redo", "done") => "New summary ready",
                ("redo", "failed") => "New summary failed",
                (_, "done") => "Meeting processed",
                (_, "failed") => "Processing failed",
                _ => return None,
            };
            Some((heading.into(), title))
        }
    }
}

pub fn meeting_of(change: &Change) -> Option<i64> {
    match change {
        Change::RecordingStarted(id) | Change::RecordingStopped(id) => *id,
        Change::JobEnded { meeting_id, .. } => Some(*meeting_id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{JobInfo, JobRef, Recording};

    fn snap(active: bool, meeting: Option<i64>, jobs: &[(i64, i64)]) -> Snapshot {
        Snapshot {
            recording: Recording {
                active,
                meeting_id: meeting,
            },
            jobs: jobs
                .iter()
                .map(|&(id, meeting_id)| JobRef { id, meeting_id })
                .collect(),
        }
    }

    fn meeting(job: Option<(i64, &str, &str)>) -> Meeting {
        Meeting {
            title: "Weekly sync".into(),
            job: job.map(|(id, kind, state)| JobInfo {
                id,
                kind: kind.into(),
                state: state.into(),
            }),
        }
    }

    #[test]
    fn sees_recording_start_and_stop() {
        let idle = snap(false, None, &[]);
        let rec = snap(true, Some(3), &[]);
        assert_eq!(
            changes(&idle, &rec),
            vec![Change::RecordingStarted(Some(3))]
        );
        assert_eq!(
            changes(&rec, &idle),
            vec![Change::RecordingStopped(Some(3))]
        );
        assert!(changes(&rec, &rec).is_empty());
    }

    #[test]
    fn sees_a_job_leaving_the_queue() {
        let before = snap(false, None, &[(1, 10), (2, 11)]);
        let after = snap(false, None, &[(2, 11), (3, 12)]);
        assert_eq!(
            changes(&before, &after),
            vec![Change::JobEnded {
                job_id: 1,
                meeting_id: 10
            }]
        );
    }

    #[test]
    fn notice_names_the_outcome_and_only_the_title() {
        let ended = Change::JobEnded {
            job_id: 1,
            meeting_id: 10,
        };
        let done = meeting(Some((1, "process", "done")));
        assert_eq!(
            notice(&ended, Some(&done)),
            Some(("Meeting processed".into(), "Weekly sync".into()))
        );
        let failed = meeting(Some((1, "redo", "failed")));
        assert_eq!(
            notice(&ended, Some(&failed)).unwrap().0,
            "New summary failed"
        );
    }

    #[test]
    fn no_notice_for_a_job_that_is_not_the_latest_or_not_finished() {
        let ended = Change::JobEnded {
            job_id: 1,
            meeting_id: 10,
        };
        assert_eq!(
            notice(&ended, Some(&meeting(Some((2, "process", "done"))))),
            None
        );
        assert_eq!(
            notice(&ended, Some(&meeting(Some((1, "process", "queued"))))),
            None
        );
        assert_eq!(notice(&ended, None), None);
    }
}
