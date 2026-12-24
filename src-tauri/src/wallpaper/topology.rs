use serde_json::Value;

// Window indices are shared with the WebViews. Compare only placement and
// identity, so swapping a preset never reattaches a window to Explorer.
pub fn same(left: &Value, right: &Value) -> bool {
    let empty = Vec::new();
    let a = left.as_array().unwrap_or(&empty);
    let b = right.as_array().unwrap_or(&empty);
    a.len() == b.len()
        && a.iter().zip(b).all(|(first, second)| {
            ["id", "x", "y", "w", "h", "scale", "primary"]
                .iter()
                .all(|&key| first[key] == second[key])
        })
}

// Stage extra windows before moving existing ones. On failure the original
// list and scene remain valid until a later retry.
pub fn reconcile<V, S>(
    views: &mut Vec<V>,
    previous: &[S],
    screens: &[S],
    create: impl Fn(usize, &S) -> Result<V, String>,
    place: impl Fn(&V, &S) -> Result<(), String>,
    islands: impl FnOnce() -> Result<(), String>,
    dispose: impl Fn(V),
) -> Result<(), String> {
    if screens.is_empty() {
        return Err("Нет доступных экранов".into());
    }
    let mut added = Vec::new();
    let mut moved = 0;
    let result = (|| {
        for (index, screen) in screens.iter().enumerate().skip(views.len()) {
            added.push(create(index, screen)?);
        }
        for (view, screen) in views.iter().zip(screens) {
            moved += 1;
            place(view, screen)?;
        }
        islands()
    })();
    if let Err(error) = result {
        for (view, screen) in views.iter().zip(previous).take(moved) {
            let _ = place(view, screen);
        }
        added.into_iter().for_each(dispose);
        return Err(error);
    }
    views.extend(added);
    views.drain(screens.len()..).for_each(dispose);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    #[test]
    fn topology_ignores_scene_edits_but_detects_dpi_primary_and_order() {
        let displays = json!([{"id":"A","scale":1,"primary":true},{"id":"B","x":-1920}]);
        let mut next = displays.clone();
        next[0]["preset"] = json!({"scene":4});
        assert!(same(&displays, &next));
        for key in ["primary", "scale", "x", "y", "w", "h", "id"] {
            let mut changed = next.clone();
            changed[0][key] = json!(2);
            assert!(!same(&displays, &changed));
        }
        next.as_array_mut().unwrap().reverse();
        assert!(!same(&displays, &next));
    }

    #[test]
    fn attach_resize_and_detach_preserve_contiguous_labels() {
        let mut views = vec![0];
        let disposed = RefCell::new(vec![]);
        let mut old = vec![10];
        for new in [vec![11, 20, 30], vec![22, 35], vec![25]] {
            reconcile(
                &mut views,
                &old,
                &new,
                |i, _| Ok(i),
                |_, _| Ok(()),
                || Ok(()),
                |v| disposed.borrow_mut().push(v),
            )
            .unwrap();
            assert_eq!(views, (0..new.len()).collect::<Vec<_>>());
            old = new;
        }
        assert_eq!(*disposed.borrow(), [2, 1]);
    }

    #[test]
    fn failed_placement_restores_old_bounds_and_disposes_staged_views() {
        let mut views = vec![0, 1];
        let log = RefCell::new(vec![]);
        let result = reconcile(
            &mut views,
            &[10, 20],
            &[30, 40, 50],
            |i, _| Ok(i),
            |&v, &s| {
                log.borrow_mut().push((v, s));
                if s == 40 {
                    Err("offline".into())
                } else {
                    Ok(())
                }
            },
            || panic!("failed before placing islands"),
            |v| log.borrow_mut().push((v, 0)),
        );
        assert!(result.is_err());
        assert_eq!(views, [0, 1]);
        assert_eq!(*log.borrow(), [(0, 30), (1, 40), (0, 10), (1, 20), (2, 0)]);
    }
}
