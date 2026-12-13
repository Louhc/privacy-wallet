pub mod contract;

use contract::{
    AppHealthResult, Command, CommandReply, ErrorCode, ErrorMessage, Failure, FailureKind,
    HealthStatus, Request, RetryGuidance, SafeError, Success, SuccessEnvelope, SuccessKind,
    Version,
};
use tauri::{webview::NewWindowResponse, Url, WebviewWindowBuilder};

/// Allow navigation only to packaged Tauri origins, plus the local dev server in debug builds.
pub fn is_allowed_navigation(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        #[cfg(all(debug_assertions, not(feature = "custom-protocol")))]
        ("http", Some("127.0.0.1")) => url.port() == Some(1420),
        _ => false,
    }
}

fn safe_failure(
    command: Command,
    request_id: String,
    code: ErrorCode,
    message: ErrorMessage,
) -> CommandReply {
    CommandReply::Failure(Failure {
        kind: FailureKind::Failure,
        version: Version::V0_3_0,
        command,
        request_id,
        error: SafeError {
            code,
            message,
            retry: RetryGuidance::Never,
        },
    })
}

/// Native compatibility probe: explicitly reports unavailable while no approved Rust Core service is attached.
#[tauri::command]
fn get_app_health(request: Request) -> CommandReply {
    match request {
        Request::GetAppHealth(env) => {
            CommandReply::Success(Box::new(Success::GetAppHealth(SuccessEnvelope {
                kind: SuccessKind::Success,
                version: Version::V0_3_0,
                request_id: env.request_id,
                result: AppHealthResult {
                    status: HealthStatus::Unavailable,
                },
            })))
        }
        other => safe_failure(
            Command::GetAppHealth,
            other.request_id().to_string(),
            ErrorCode::Invalid,
            ErrorMessage::CheckInput,
        ),
    }
}

/// Native capability probe: reports unavailable while no approved Rust Core service is attached.
#[tauri::command]
fn get_capabilities(request: Request) -> CommandReply {
    match request {
        Request::GetCapabilities(env) => safe_failure(
            Command::GetCapabilities,
            env.request_id,
            ErrorCode::Unavailable,
            ErrorMessage::Unavailable,
        ),
        other => safe_failure(
            Command::GetCapabilities,
            other.request_id().to_string(),
            ErrorCode::Invalid,
            ErrorMessage::CheckInput,
        ),
    }
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let main_config = app
                .config()
                .app
                .windows
                .iter()
                .find(|win| win.label == "main")
                .cloned()
                .ok_or("missing main window configuration")?;

            WebviewWindowBuilder::from_config(app, &main_config)?
                .on_navigation(is_allowed_navigation)
                .on_new_window(|_url, _features| NewWindowResponse::Deny)
                .build()?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_app_health, get_capabilities])
        .run(tauri::generate_context!())
        .expect("Unable to start the desktop shell");
}

#[cfg(test)]
mod tests {
    use super::*;
    use contract::{EmptyArgs, ReadRequestEnvelope, RequestKind};

    #[test]
    fn navigation_allows_only_packaged_origins_and_blocks_external_or_unsafe_urls() {
        assert!(is_allowed_navigation(
            &Url::parse("tauri://localhost/index.native.html").unwrap()
        ));
        assert!(is_allowed_navigation(
            &Url::parse("http://tauri.localhost/index.native.html").unwrap()
        ));
        assert!(is_allowed_navigation(
            &Url::parse("https://tauri.localhost/index.native.html").unwrap()
        ));

        for blocked in [
            "https://example.com/",
            "http://example.com/",
            "http://localhost:8080/",
            "http://127.0.0.1:8080/",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "data:text/html,<h1>nope</h1>",
        ] {
            assert!(
                !is_allowed_navigation(&Url::parse(blocked).unwrap()),
                "must block navigation to {}",
                blocked
            );
        }
    }

    #[test]
    fn native_probe_commands_enforce_command_match_and_report_unavailable() {
        let health_req = Request::GetAppHealth(ReadRequestEnvelope {
            kind: RequestKind::Request,
            version: Version::V0_3_0,
            request_id: "r-health".into(),
            args: EmptyArgs {},
        });
        assert!(matches!(
            get_app_health(health_req),
            CommandReply::Success(reply)
                if matches!(reply.as_ref(), Success::GetAppHealth(env)
                    if env.request_id == "r-health" && env.result.status == HealthStatus::Unavailable)
        ));

        let cap_req = Request::GetCapabilities(ReadRequestEnvelope {
            kind: RequestKind::Request,
            version: Version::V0_3_0,
            request_id: "r-cap".into(),
            args: EmptyArgs {},
        });
        assert!(matches!(
            get_capabilities(cap_req.clone()),
            CommandReply::Failure(fail)
                if fail.command == Command::GetCapabilities
                    && fail.request_id == "r-cap"
                    && fail.error.code == ErrorCode::Unavailable
        ));

        // Mismatched inner command passed to get_app_health must fail with Invalid
        assert!(matches!(
            get_app_health(cap_req),
            CommandReply::Failure(fail)
                if fail.command == Command::GetAppHealth
                    && fail.request_id == "r-cap"
                    && fail.error.code == ErrorCode::Invalid
        ));
    }
}
