//! A document's history: where it has been, and the open that is still loading.

use crate::position::Position;

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Target {
    pub path: String,
    pub hash: Option<String>,
    pub position: Option<Position>,
}

/// What a finished load does to the history.
#[derive(Clone, Copy, Debug)]
pub enum Commit {
    /// Opened: a new visit, unless it is the place already shown.
    Open,
    /// Went back or forward, to this visit.
    Move(usize),
}

const HISTORY_LIMIT: usize = 100;

#[derive(Default)]
pub struct Navigation {
    entries: Vec<Target>,
    index: usize,
    busy: bool,
    generation: u64,
}

impl Navigation {
    /// Can go back, can go forward.
    pub fn state(&self) -> (bool, bool) {
        (
            !self.busy && self.index > 0,
            !self.busy && self.index + 1 < self.entries.len(),
        )
    }
    fn current(&mut self) -> Option<&mut Target> {
        self.entries.get_mut(self.index)
    }
    pub fn loading(&self) -> bool {
        self.busy
    }
    pub fn is_current(&self, generation: u64) -> bool {
        self.generation == generation
    }

    pub fn update_position(&mut self, path: &str, position: &Position) {
        if let Some(current) = self.current().filter(|current| current.path == path) {
            current.position = Some(position.clone())
        }
    }

    /// The reader goes somewhere else in the open document: back returns to `from`.
    pub fn jump(&mut self, path: &str, from: Position) {
        if self.busy || self.current().is_none_or(|current| current.path != path) {
            return;
        }
        self.update_position(path, &from);
        // Until the reader arrives and the new place is saved.
        self.push(Target { path: path.into(), hash: None, position: Some(from) })
    }

    /// A new open replaces one still loading (a slow PDF or conversion), so it never waits.
    pub fn start_open(&mut self) -> u64 {
        if self.busy {
            self.generation += 1
        }
        self.busy = true;
        self.generation
    }

    pub fn start_move(&mut self, back: bool) -> Option<(u64, Target, Commit)> {
        let index = if back { self.index.checked_sub(1)? } else { self.index + 1 };
        let target = self.entries.get(index)?.clone();
        if self.busy {
            return None;
        }
        self.busy = true;
        Some((self.generation, target, Commit::Move(index)))
    }

    /// The load ended, with the target and the position it was given, or without success.
    /// False: a newer one has taken its place.
    pub fn finish(&mut self, generation: u64, target: Option<Target>, commit: Commit) -> bool {
        if !self.is_current(generation) {
            return false;
        }
        self.busy = false;
        match (target, commit) {
            (Some(_), Commit::Move(index)) => self.index = index,
            (Some(target), Commit::Open) => self.push(target),
            (None, _) => {}
        }
        true
    }

    /// `asked`: the open named a position, so it is a place to return from.
    pub fn finish_open(&mut self, generation: u64, target: Option<Target>, asked: bool) -> bool {
        if let (true, false, Some(target)) = (self.is_current(generation), asked, &target) {
            if let Some(current) = self
                .current()
                .filter(|current| current.path == target.path && current.hash == target.hash)
            {
                *current = target.clone();
                self.busy = false;
                return true;
            }
        }
        self.finish(generation, target, Commit::Open)
    }

    fn push(&mut self, target: Target) {
        self.entries.truncate(self.index + 1);
        self.entries.push(target);
        if self.entries.len() > HISTORY_LIMIT {
            self.entries.remove(0);
        }
        self.index = self.entries.len() - 1
    }

    pub fn clear(&mut self) {
        self.generation += 1;
        self.entries.clear();
        self.index = 0;
        self.busy = false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(top: f64) -> Position {
        Position { zoom: 1.25, top, left: 12., page: None, rotation: None, end: None }
    }
    /// What `open` and `move` load, without a disk.
    fn open(nav: &mut Navigation, path: &str, hash: Option<&str>, position: Option<Position>) {
        let generation = nav.start_open();
        let asked = position.is_some();
        let target = Target {
            path: path.into(),
            hash: hash.map(Into::into),
            position: Some(position.unwrap_or(at(0.))),
        };
        assert!(nav.finish_open(generation, Some(target), asked))
    }
    fn go(nav: &mut Navigation, back: bool) -> Option<Target> {
        let (generation, target, commit) = nav.start_move(back)?;
        assert!(nav.finish(generation, Some(target.clone()), commit));
        Some(target)
    }

    #[test]
    fn back_and_forward_restore_each_visit() {
        let mut nav = Navigation::default();
        assert_eq!(nav.state(), (false, false));
        open(&mut nav, "a.md", None, None);
        nav.update_position("a.md", &at(740.));
        open(&mut nav, "b.pdf", None, None);
        nav.update_position("b.pdf", &Position { page: Some(3), ..at(5.) });
        assert_eq!(nav.state(), (true, false));
        assert_eq!(go(&mut nav, true).unwrap().position, Some(at(740.)));
        assert_eq!(nav.state(), (false, true));
        assert_eq!(go(&mut nav, false).unwrap().position.unwrap().page, Some(3));
        assert!(go(&mut nav, false).is_none())
    }

    #[test]
    fn fragments_of_one_file_keep_their_own_positions() {
        let mut nav = Navigation::default();
        open(&mut nav, "a.md", None, None);
        nav.update_position("a.md", &at(740.));
        open(&mut nav, "a.md", Some("#later"), None);
        nav.update_position("a.md", &at(1500.));
        assert_eq!(go(&mut nav, true).unwrap().position, Some(at(740.)));
        let later = go(&mut nav, false).unwrap();
        assert_eq!((later.hash.as_deref(), later.position), (Some("#later"), Some(at(1500.))))
    }

    #[test]
    fn a_jump_can_be_undone_and_redone() {
        let mut nav = Navigation::default();
        open(&mut nav, "a.pdf", None, None);
        nav.jump("other.pdf", at(1.));
        assert_eq!(nav.state(), (false, false));
        nav.jump("a.pdf", at(1.));
        nav.update_position("a.pdf", &at(9000.));
        assert_eq!(go(&mut nav, true).unwrap().position, Some(at(1.)));
        assert_eq!(go(&mut nav, false).unwrap().position, Some(at(9000.)))
    }

    #[test]
    fn a_bookmark_in_the_open_document_is_a_place_to_return_from() {
        let mut nav = Navigation::default();
        open(&mut nav, "a.pdf", None, None);
        nav.update_position("a.pdf", &at(740.));
        open(&mut nav, "a.pdf", None, Some(at(9.)));
        assert_eq!(go(&mut nav, true).unwrap().position, Some(at(740.)))
    }

    #[test]
    fn a_new_destination_ends_forward_and_the_same_one_adds_nothing() {
        let mut nav = Navigation::default();
        open(&mut nav, "a.md", None, None);
        open(&mut nav, "b.md", None, None);
        go(&mut nav, true);
        open(&mut nav, "c.md", None, None);
        assert!(go(&mut nav, false).is_none());
        open(&mut nav, "c.md", None, None);
        assert_eq!(go(&mut nav, true).unwrap().path, "a.md");
        assert_eq!(nav.state(), (false, true))
    }

    #[test]
    fn a_failed_load_changes_nothing_and_a_newer_open_wins() {
        let mut nav = Navigation::default();
        open(&mut nav, "a.md", None, None);
        let failed = nav.start_open();
        assert_eq!(nav.state(), (false, false));
        assert!(nav.start_move(true).is_none());
        assert!(nav.finish_open(failed, None, false));
        let slow = nav.start_open();
        let quick = nav.start_open();
        let target = |path: &str| Some(Target { path: path.into(), ..Default::default() });
        assert!(nav.finish_open(quick, target("quick.md"), false));
        assert!(!nav.finish_open(slow, target("slow.pdf"), false));
        assert_eq!(go(&mut nav, true).unwrap().path, "a.md");
        assert_eq!(go(&mut nav, false).unwrap().path, "quick.md");
        let closed = nav.start_open();
        nav.clear();
        assert!(!nav.finish_open(closed, target("late.md"), false));
        assert_eq!(nav.state(), (false, false))
    }
}
