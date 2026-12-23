//! Starts the service in a process group of its own, so uv and Python can be ended together. The job
//! worker has its own session and is not in the group: it stops when the service's end of its stdin
//! closes, as the service does when this app is gone.

use std::io;
use std::os::unix::process::CommandExt;
use std::process::{Child, Command};

pub struct Job {
    /// The child's process id, which is also its group's number.
    group: libc::pid_t,
}

impl Job {
    /// Does nothing once the child has ended and been waited for: the number is free again then, and
    /// could be another program's group.
    pub fn terminate(&self) {
        if self.is_ours() {
            // SAFETY: a plain system call.
            unsafe { libc::killpg(self.group, libc::SIGKILL) };
        }
    }

    /// Whether the child is still there to be waited for, running or not; it stays so after the look.
    fn is_ours(&self) -> bool {
        let options = libc::WEXITED | libc::WNOHANG | libc::WNOWAIT;
        let id = self.group.unsigned_abs();
        // SAFETY: a zeroed siginfo_t is valid, and the call only writes to it.
        unsafe {
            let mut info: libc::siginfo_t = std::mem::zeroed();
            libc::waitid(libc::P_PID, id, &mut info, options) == 0
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        self.terminate();
    }
}

pub fn spawn_in_job(command: &mut Command) -> io::Result<(Child, Job)> {
    // Group 0 means a new group with the child's own process id.
    let child = command.process_group(0).spawn()?;
    let group = libc::pid_t::try_from(child.id()).map_err(io::Error::other)?;
    Ok((child, Job { group }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    #[test]
    fn ends_the_child_and_what_it_started() {
        let mut command = Command::new("sh");
        command
            .args(["-c", "sleep 60 & echo $!; wait"])
            .stdout(Stdio::piped());
        let (mut child, job) = spawn_in_job(&mut command).unwrap();
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let grandchild: libc::pid_t = line.trim().parse().unwrap();
        job.terminate();
        child.wait().unwrap();
        let limit = Instant::now() + Duration::from_secs(5);
        while running(grandchild) {
            assert!(Instant::now() < limit, "the grandchild is still running");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn lets_go_of_the_number_once_the_child_was_waited_for() {
        let mut command = Command::new("sh");
        command.args(["-c", "read _"]).stdin(Stdio::piped());
        let (mut child, job) = spawn_in_job(&mut command).unwrap();
        assert!(job.is_ours());
        // Waiting closes its stdin first, which ends it.
        child.wait().unwrap();
        assert!(!job.is_ours());
    }

    /// A killed process that nobody has reaped yet still answers signals, so its state is read.
    fn running(pid: libc::pid_t) -> bool {
        let out = Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .unwrap();
        let state = String::from_utf8_lossy(&out.stdout);
        !state.trim().is_empty() && !state.trim().starts_with('Z')
    }
}
