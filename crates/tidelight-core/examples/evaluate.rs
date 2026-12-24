//! Compare live visual cues to labeled intervals, keeping full history across gaps.
use std::io::{self, BufRead};
use tidelight_core::{Analyzer, Section, HOP, RATE};

const SECTIONS: [Section; 7] = [
    Section::Silence,
    Section::Intro,
    Section::Verse,
    Section::Buildup,
    Section::Drop,
    Section::Chorus,
    Section::Outro,
];

struct Interval {
    start: u64,
    end: u64,
    voice: Option<bool>,
    section: Option<Section>,
}

fn labels(input: &str) -> Result<Vec<Interval>, String> {
    let mut spans = Vec::new();
    let mut previous = 0;
    for (i, line) in input.lines().enumerate() {
        let line = line.split('#').next().unwrap().trim();
        if line.is_empty() {
            continue;
        }
        let error = || format!("invalid or overlapping annotation on line {}", i + 1);
        let fields: Vec<_> = line.split_whitespace().collect();
        let [a, b, v, s] = fields.as_slice() else {
            return Err(error());
        };
        let start = a.parse().map_err(|_| error())?;
        let end = b.parse().map_err(|_| error())?;
        let voice = match *v {
            "1" => Some(true),
            "0" => Some(false),
            "-" => None,
            _ => return Err(error()),
        };
        let section = if *s == "-" {
            None
        } else {
            Some(
                SECTIONS
                    .into_iter()
                    .find(|x| format!("{x:?}").eq_ignore_ascii_case(s))
                    .ok_or_else(error)?,
            )
        };
        if start < previous || start >= end || (voice.is_none() && section.is_none()) {
            return Err(error());
        }
        spans.push(Interval {
            start,
            end,
            voice,
            section,
        });
        previous = end;
    }
    if spans.is_empty() {
        return Err("no annotations".into());
    }
    Ok(spans)
}

#[derive(Default)]
struct Scores {
    sum: [f64; 2],
    peak: [f32; 2],
    voice: [[usize; 2]; 2],
    sections: [[usize; 7]; 7],
}

fn evaluate(mut pcm: impl BufRead, spans: &[Interval]) -> Result<Scores, String> {
    let mut analyzer = Analyzer::new();
    let mut result = Scores::default();
    let mut bytes = [0; HOP * 4];
    let mut frame = 0u64;
    let mut current = 0;
    let mut count = 0;
    let mut samples = 0;
    while !pcm.fill_buf().map_err(|e| e.to_string())?.is_empty() {
        let n = pcm.read_exact(&mut bytes);
        match n {
            Ok(()) => samples += HOP as u64,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        }
        analyzer.update(&bytes, 50);
        let midpoint = (2 * frame + 1) * HOP as u64 * 500 / RATE as u64;
        frame += 1;
        while current < spans.len() && midpoint >= spans[current].end {
            if count == 0 {
                return Err(format!("interval {} contains no frame center", current + 1));
            }
            current += 1;
            count = 0;
        }
        let Some(span) = spans.get(current) else {
            continue;
        };
        if midpoint < span.start {
            continue;
        }
        count += 1;
        let f = analyzer.features();
        if let Some(v) = span.voice {
            result.sum[v as usize] += f64::from(f[5]);
            result.peak[v as usize] = result.peak[v as usize].max(f[5]);
            result.voice[v as usize][usize::from(f[5] >= 0.5)] += 1;
        }
        if let Some(section) = span.section {
            result.sections[section as usize][f[7] as usize] += 1;
        }
    }
    if current < spans.len()
        && (current + 1 != spans.len()
            || count == 0
            || spans[current].end > samples * 1000 / RATE as u64)
    {
        return Err("annotations exceed complete input frames or contain no frame center".into());
    }
    Ok(result)
}

fn main() -> Result<(), String> {
    let path = std::env::args_os()
        .nth(1)
        .ok_or("expected annotation file")?;
    let spans = labels(&std::fs::read_to_string(path).map_err(|e| e.to_string())?)?;
    let scores = evaluate(io::stdin().lock(), &spans)?;
    let [[tn, fp], [fn_, tp]] = scores.voice;
    println!("voice threshold=0.5 TP={tp} FN={fn_} FP={fp} TN={tn}");
    for (label, row) in scores.voice.iter().enumerate() {
        let frames: usize = row.iter().sum();
        if frames > 0 {
            println!(
                "voice={label} frames={frames} mean={:.4} peak={:.4}",
                scores.sum[label] / frames as f64,
                scores.peak[label]
            );
        }
    }
    println!("expected / predicted {SECTIONS:?}");
    for (section, row) in SECTIONS.iter().zip(scores.sections) {
        if row.iter().any(|n| *n != 0) {
            println!("{section:?} {row:?}");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_labels() {
        for input in [
            "",
            "0 10 - -",
            "0 40 1 -\n35 60 0 -",
            "20 10 1 -",
            "0 20 - chorus2",
        ] {
            assert!(labels(input).is_err());
        }
    }
    #[test]
    fn gaps_and_missing_labels_do_not_count() {
        let spans = labels("0 20 0 silence\n50 60 1 -\n60 100 - Verse").unwrap();
        let data = vec![0; 6 * HOP * 4];
        let scores = evaluate(&data[..], &spans).unwrap();
        assert_eq!(scores.voice, [[1, 0], [1, 0]]);
        assert_eq!(scores.sections[0][0], 1);
        assert_eq!(scores.sections[2][0], 2);
        assert!(evaluate(&data[..HOP * 4], &spans).is_err());
    }
}
