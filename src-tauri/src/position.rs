//! Where a reader is in a document, as in src/shared/reading-position.ts.

use serde_json::{json, Value};

pub const ZOOM_STEPS: [f64; 11] = [0.5, 0.67, 0.8, 1., 1.1, 1.25, 1.5, 1.75, 2., 2.5, 3.];

#[derive(Clone, Debug, PartialEq)]
pub struct Position {
    pub zoom: f64,
    pub top: f64,
    pub left: f64,
    pub page: Option<u64>,
    pub rotation: Option<u64>,
    pub end: Option<f64>,
}

/// A number as JavaScript writes it: 1, not 1.0.
pub fn number(value: f64) -> Value {
    if value.fract() == 0. && value.abs() < 9e15 {
        json!(value as i64)
    } else {
        json!(value)
    }
}

/// A whole number, also when it was written as 3.0.
fn whole(value: &Value) -> Option<u64> {
    value.as_f64().filter(|n| n.fract() == 0. && *n >= 0. && *n <= 9007199254740991.).map(|n| n as u64)
}

impl Position {
    pub fn start(zoom: f64, page: Option<u64>) -> Self {
        Position { zoom, top: 0., left: 0., page, rotation: None, end: None }
    }

    pub fn read(value: &Value) -> Option<Self> {
        let zoom = value["zoom"].as_f64().filter(|zoom| ZOOM_STEPS.contains(zoom))?;
        let scroll = |key: &str| value[key].as_f64().filter(|n| *n >= 0.).map(|n| n.min(1e9));
        let page = match value.get("page") {
            None => None,
            Some(page) => Some(whole(page).filter(|page| *page >= 1)?),
        };
        let end = match value.get("end") {
            None => None,
            Some(end) => Some(end.as_f64().filter(|end| *end > 0.)?),
        };
        Some(Position {
            zoom,
            top: scroll("scrollTop")?,
            left: scroll("scrollLeft")?,
            page,
            rotation: whole(&value["rotation"]).filter(|turn| [90, 180, 270].contains(turn)),
            end,
        })
    }

    pub fn json(&self) -> Value {
        let mut value = json!({ "zoom": number(self.zoom), "scrollTop": number(self.top),
                                "scrollLeft": number(self.left) });
        if let Some(page) = self.page {
            value["page"] = page.into()
        }
        if let Some(rotation) = self.rotation {
            value["rotation"] = rotation.into()
        }
        if let Some(end) = self.end {
            value["end"] = number(end)
        }
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_position_survives_and_a_damaged_one_does_not() {
        let good = json!({ "zoom": 1.25, "scrollTop": 740, "scrollLeft": 12, "page": 3,
                           "rotation": 90, "end": 12 });
        assert_eq!(Position::read(&good).unwrap().json(), good);
        let odd = json!({ "zoom": 1, "scrollTop": 1e12, "scrollLeft": 0.5, "rotation": 45 });
        let kept = json!({ "zoom": 1, "scrollTop": 1000000000, "scrollLeft": 0.5 });
        assert_eq!(Position::read(&odd).unwrap().json(), kept);
        for bad in [
            json!(null),
            json!({ "zoom": 1.3, "scrollTop": 0, "scrollLeft": 0 }),
            json!({ "zoom": 1, "scrollTop": -1, "scrollLeft": 0 }),
            json!({ "zoom": 1, "scrollTop": 0 }),
            json!({ "zoom": 1, "scrollTop": 0, "scrollLeft": 0, "page": 0 }),
            json!({ "zoom": 1, "scrollTop": 0, "scrollLeft": 0, "page": 1.5 }),
            json!({ "zoom": 1, "scrollTop": 0, "scrollLeft": 0, "end": 0 }),
        ] {
            assert_eq!(Position::read(&bad), None, "{bad}")
        }
    }
}
