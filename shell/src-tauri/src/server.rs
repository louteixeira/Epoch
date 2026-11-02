//! Starts the bundled server (backend/serve.py, frozen by PyInstaller) and waits for it.

use std::{
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    path::Path,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

/// Used unless it's taken, in which case another is picked once and saved.
pub const DEFAULT_PORT: u16 = 47613;

/// The installed app keeps people signed in for this long (the server's default is a day).
const REFRESH_TOKEN_DAYS: &str = "30";

/// The saved port if it's free, else the default, else any free one.
pub fn choose_port(saved: Option<u16>) -> u16 {
    let preferred = saved.unwrap_or(DEFAULT_PORT);
    if TcpListener::bind((Ipv4Addr::LOCALHOST, preferred)).is_ok() {
        return preferred;
    }
    TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .and_then(|listener| listener.local_addr())
        .map(|address| address.port())
        .unwrap_or(preferred)
}

/// The running server. Dropping it stops the server.
pub struct Server {
    child: Child,
    // Stops the server even if the app crashes or Windows logs off before Drop runs
    #[cfg(windows)]
    _job: Option<job::Job>,
}

impl Server {
    pub fn spawn(exe: &Path, port: u16, data_dir: &Path) -> std::io::Result<Self> {
        let mut command = Command::new(exe);
        command
            .arg("--port")
            .arg(port.to_string())
            .arg("--data-dir")
            .arg(data_dir)
            .env("JWT_REFRESH_DAYS", REFRESH_TOKEN_DAYS)
            // It logs to the data folder's logs/server.log
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let child = command.spawn()?;
        #[cfg(windows)]
        let _job = job::Job::kill_on_close(&child);
        Ok(Self {
            child,
            #[cfg(windows)]
            _job,
        })
    }

    pub fn has_exited(&mut self) -> bool {
        !matches!(self.child.try_wait(), Ok(None))
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Polls /api/health/ until it answers, the time runs out, or `gave_up` says to stop.
pub fn wait_until_healthy(port: u16, timeout: Duration, mut gave_up: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if is_healthy(port) {
            return true;
        }
        if gave_up() {
            return false;
        }
        thread::sleep(Duration::from_millis(250));
    }
    false
}

fn is_healthy(port: u16) -> bool {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(1)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let request = format!("GET /api/health/ HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);
    response.split_whitespace().nth(1) == Some("200")
}

#[cfg(windows)]
mod job {
    use std::{ffi::c_void, mem, os::windows::io::AsRawHandle, process::Child, ptr};

    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE},
        System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
    };

    /// A Windows job object that ends its processes when its handle closes, which
    /// Windows does for us when the app exits for any reason.
    pub struct Job(HANDLE);

    // The handle is only closed, once, in Drop
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn kill_on_close(child: &Child) -> Option<Self> {
            unsafe {
                let handle = CreateJobObjectW(ptr::null(), ptr::null());
                if handle.is_null() {
                    return None;
                }
                let job = Self(handle);
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let limited = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const c_void,
                    mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                let assigned = AssignProcessToJobObject(handle, child.as_raw_handle() as HANDLE);
                (limited != 0 && assigned != 0).then_some(job)
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}
