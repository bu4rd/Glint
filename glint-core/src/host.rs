use crate::error::{Error, Result};
use serde::Serialize;
use std::future::Future;
use std::pin::Pin;
use std::sync::{LazyLock, OnceLock};
use tokio::runtime::{Handle, Runtime};
use tokio::task::JoinHandle;

type Emitter = Box<dyn Fn(&str, serde_json::Value) + Send + Sync>;
type AudioFuture = Pin<Box<dyn Future<Output = Result<(Vec<u8>, String)>> + Send>>;
type AudioFetcher = Box<dyn Fn(String) -> AudioFuture + Send + Sync>;

static EMITTER: OnceLock<Emitter> = OnceLock::new();
static SIGNED_IN_AUDIO: OnceLock<AudioFetcher> = OnceLock::new();
static RUNTIME: LazyLock<Runtime> = LazyLock::new(|| Runtime::new().expect("tokio runtime"));

pub fn runtime() -> Handle {
    Handle::try_current().unwrap_or_else(|_| RUNTIME.handle().clone())
}

pub fn spawn<F>(future: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    runtime().spawn(future)
}

pub fn on_emit(emitter: impl Fn(&str, serde_json::Value) + Send + Sync + 'static) {
    let _ = EMITTER.set(Box::new(emitter));
}

pub fn emit(event: &str, payload: impl Serialize) {
    if let (Some(emitter), Ok(value)) = (EMITTER.get(), serde_json::to_value(payload)) {
        emitter(event, value);
    }
}

pub fn on_signed_in_audio<F>(fetch: impl Fn(String) -> F + Send + Sync + 'static)
where
    F: Future<Output = Result<(Vec<u8>, String)>> + Send + 'static,
{
    let _ = SIGNED_IN_AUDIO.set(Box::new(move |video| Box::pin(fetch(video))));
}

pub async fn signed_in_audio(video_id: &str) -> Result<(Vec<u8>, String)> {
    match SIGNED_IN_AUDIO.get() {
        Some(fetch) => fetch(video_id.to_owned()).await,
        None => Err(Error::msg("signed-in playback is not available here")),
    }
}
