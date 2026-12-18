use super::*;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path as Param, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response, Sse, sse::Event},
    routing::{get, post},
};
use tokio_stream::{StreamExt, wrappers::WatchStream};
#[derive(rust_embed::RustEmbed)]
#[folder = "dist/"]
struct Assets;
#[derive(Clone)]
struct App {
    host: String,
    key: String,
    changes: tokio::sync::watch::Receiver<i64>,
}
fn valid(app: &App, h: &HeaderMap) -> bool {
    h.get("host").is_some_and(|v| v == &app.host) && h.get("x-sdw").is_some_and(|v| v == &app.key)
}
async fn asset(State(app): State<App>, req: axum::extract::Request) -> Response {
    if req.headers().get("host").is_none_or(|v| v != &app.host) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let path = req.uri().path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let Some(file) = Assets::get(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = if path.ends_with("js") {
        "text/javascript"
    } else if path.ends_with("css") {
        "text/css"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "text/html"
    };
    let bytes = file.data.into_owned();
    (
        [
            ("content-type", mime),
            ("cache-control", "no-store"),
            ("x-frame-options", "DENY"),
            ("content-security-policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"),
        ],
        bytes,
    )
        .into_response()
}
async fn action(State(app): State<App>, headers: HeaderMap, Json(mut a): Json<Args>) -> Response {
    if !valid(&app, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let res = (|| -> Result<Value> {
        use base64::Engine;
        let upload = a
            .remove("upload")
            .map(|data| base64::engine::general_purpose::STANDARD.decode(data))
            .transpose()?;
        actions::run(&mut Store::open()?, &a, true, upload.as_deref())
    })();
    match res {
        Ok(v) => Json(v).into_response(),
        Err(e) => (StatusCode::CONFLICT, e.to_string()).into_response(),
    }
}
async fn attachment(
    State(app): State<App>,
    headers: HeaderMap,
    Param(hash): Param<String>,
) -> Response {
    if !valid(&app, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let res = Store::open().and_then(|s| {
        Ok(s.db
            .query_row("SELECT data FROM blobs WHERE hash=?", [hash], |r| {
                r.get::<_, Vec<u8>>(0)
            })?)
    });
    match res {
        Ok(bytes) => bytes.into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}
async fn events(State(app): State<App>, headers: HeaderMap) -> Response {
    if !valid(&app, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    Sse::new(
        WatchStream::new(app.changes)
            .map(|n| Ok::<_, std::convert::Infallible>(Event::default().data(n.to_string()))),
    )
    .into_response()
}
fn history_count() -> Result<i64> {
    Ok(Store::open()?
        .db
        .query_row("SELECT count(*) FROM history", [], |row| row.get(0))?)
}
pub async fn serve(port: u16) -> Result<()> {
    let (updates, changes) = tokio::sync::watch::channel(history_count()?);
    let socket = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let host = socket.local_addr()?.to_string();
    let key = uuid::Uuid::new_v4().to_string();
    tokio::spawn(async move {
        while !updates.is_closed() {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            match tokio::task::spawn_blocking(history_count).await {
                Ok(Ok(n)) => {
                    updates.send_if_modified(|last| {
                        let changed = *last != n;
                        *last = n;
                        changed
                    });
                }
                Ok(Err(e)) => eprintln!("Workspace watcher: {e}"),
                Err(e) => eprintln!("Workspace watcher failed: {e}"),
            }
        }
    });
    println!("SDW http://{host}/#key={key}");
    let app = Router::new()
        .route("/api", post(action))
        .route("/file/{hash}", get(attachment))
        .route("/events", get(events))
        .fallback(asset)
        .layer(DefaultBodyLimit::max(40 * 1024 * 1024))
        .with_state(App { host, key, changes });
    axum::serve(socket, app).await?;
    Ok(())
}
