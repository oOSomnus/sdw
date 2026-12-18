use super::*;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path as Param, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response, Sse, sse::Event},
    routing::{get, post},
};
use tokio_stream::{StreamExt, wrappers::IntervalStream};
#[derive(rust_embed::RustEmbed)]
#[folder = "dist/"]
struct Assets;
#[derive(Clone)]
struct App {
    host: String,
    key: String,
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
    let bytes = if path == "index.html" {
        String::from_utf8_lossy(&file.data)
            .replace(
                "<head>",
                &format!("<head><meta name='sdw' content='{}'>", app.key),
            )
            .into_bytes()
    } else {
        file.data.into_owned()
    };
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
        let mut s = Store::open()?;
        if let Some(data) = a.remove("upload") {
            use base64::Engine;
            let h = s.attach(&base64::engine::general_purpose::STANDARD.decode(data)?)?;
            a.insert("hash".into(), h);
        }
        actions::run(&mut s, &a, true)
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
async fn events() -> impl IntoResponse {
    let mut last = 0;
    Sse::new(
        IntervalStream::new(tokio::time::interval(std::time::Duration::from_secs(2))).filter_map(
            move |_| {
                let n = Store::open()
                    .ok()?
                    .db
                    .query_row("SELECT count(*) FROM history", [], |r| r.get::<_, i64>(0))
                    .ok()?;
                if n == last {
                    return None;
                }
                last = n;
                Some(Ok::<_, std::convert::Infallible>(
                    Event::default().data(n.to_string()),
                ))
            },
        ),
    )
}
pub async fn serve(port: u16) -> Result<()> {
    Store::open()?;
    let socket = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let host = socket.local_addr()?.to_string();
    println!("SDW http://{host}");
    let app = Router::new()
        .route("/api", post(action))
        .route("/file/{hash}", get(attachment))
        .route("/events", get(events))
        .fallback(asset)
        .layer(DefaultBodyLimit::max(40 * 1024 * 1024))
        .with_state(App {
            host,
            key: uuid::Uuid::new_v4().to_string(),
        });
    axum::serve(socket, app).await?;
    Ok(())
}
