use std::cell::RefCell;

use serde::{Deserialize, Serializer};

use crate::{Line, Options, SongScript, romanize_lines};

#[derive(Deserialize)]
struct Request {
    lines: Vec<Line>,
    options: Options,
}

// The worker owns the engine and sends exactly one request at a time.
thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare_input(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn romanize() -> usize {
    let request = INPUT.with_borrow(|input| serde_json::from_slice::<Request>(input));
    let Ok(request) = request else {
        return 0;
    };
    // The worker reads a signed i32. Reserve negative lengths for
    // dictionary requests, keeping zero for malformed input.
    let lines = match romanize_lines(request.lines, request.options) {
        Ok(lines) => lines,
        Err(SongScript::Chinese) => return (-1_isize) as usize,
        Err(SongScript::Japanese) => return (-2_isize) as usize,
        Err(_) => return 0,
    };
    OUTPUT.with_borrow_mut(|buffer| {
        buffer.clear();
        // Serialize each line while it is live. Neither the input nor the
        // readings need to stay allocated for the rest of the song.
        let mut output = serde_json::Serializer::new(&mut *buffer);
        if output.collect_seq(lines).is_err() {
            buffer.clear();
        }
        buffer.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(|output| output.as_ptr())
}
