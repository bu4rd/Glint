use super::media::Media;
use gstreamer as gst;
use gstreamer::prelude::*;
use parking_lot::Mutex;
use std::sync::Arc;

pub enum Signal {
    Ended,
    Failed(String),
}

pub struct Player {
    bin: gst::Element,
    user_agent: Arc<Mutex<Option<&'static str>>>,
}

fn seconds(t: gst::ClockTime) -> f64 {
    t.nseconds() as f64 / 1e9
}

impl Player {
    pub fn new() -> Result<Self, String> {
        gst::init().map_err(|e| e.to_string())?;
        let bin = gst::ElementFactory::make("playbin").build().map_err(|e| format!("GStreamer playbin is missing ({e})"))?;
        let user_agent: Arc<Mutex<Option<&'static str>>> = Arc::default();
        let shared = user_agent.clone();
        bin.connect("source-setup", false, move |args| {
            if let (Some(agent), Some(Ok(source))) = (*shared.lock(), args.get(1).map(|a| a.get::<gst::Element>())) {
                if source.has_property("user-agent") {
                    source.set_property("user-agent", agent);
                }
            }
            None
        });
        Ok(Self { bin, user_agent })
    }

    pub fn load(&self, media: &Media) {
        let _ = self.bin.set_state(gst::State::Null);
        *self.user_agent.lock() = media.user_agent;
        self.bin.set_property("uri", media.uri.as_str());
        let _ = self.bin.set_state(gst::State::Playing);
    }

    pub fn set_playing(&self, playing: bool) {
        let _ = self.bin.set_state(if playing { gst::State::Playing } else { gst::State::Paused });
    }

    pub fn stop(&self) {
        let _ = self.bin.set_state(gst::State::Null);
    }

    pub fn seek(&self, secs: f64) {
        let _ = self.bin.seek_simple(gst::SeekFlags::FLUSH | gst::SeekFlags::KEY_UNIT, gst::ClockTime::from_nseconds((secs.max(0.0) * 1e9) as u64));
    }

    pub fn set_volume(&self, volume: f32) {
        self.bin.set_property("volume", f64::from(volume).powi(2));
    }

    pub fn position(&self) -> Option<f64> {
        self.bin.query_position::<gst::ClockTime>().map(seconds)
    }

    pub fn duration(&self) -> Option<f64> {
        self.bin.query_duration::<gst::ClockTime>().map(seconds)
    }

    pub fn poll(&self) -> Option<Signal> {
        let bus = self.bin.bus()?;
        while let Some(message) = bus.pop() {
            match message.view() {
                gst::MessageView::Eos(_) => return Some(Signal::Ended),
                gst::MessageView::Error(e) => return Some(Signal::Failed(e.error().to_string())),
                _ => {}
            }
        }
        None
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        self.stop();
    }
}
