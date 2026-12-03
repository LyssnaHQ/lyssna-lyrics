use std::{cell::RefCell, io::Cursor};

use symphonia::core::{
    audio::SampleBuffer,
    codecs::{CODEC_TYPE_AAC, DecoderOptions},
    errors::Error,
    formats::FormatOptions,
    io::MediaSourceStream,
    meta::MetadataOptions,
    probe::Hint,
};

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare_input(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|buffer| {
        buffer.resize(len, 0);
        buffer.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn decode() -> usize {
    let input = INPUT.with_borrow_mut(std::mem::take);
    let output = decode_wav(input).unwrap_or_default();
    OUTPUT.with_borrow_mut(|buffer| {
        *buffer = output;
        buffer.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(|buffer| buffer.as_ptr())
}

fn decode_wav(input: Vec<u8>) -> Option<Vec<u8>> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(input)), Default::default());
    let mut format = symphonia::default::get_probe()
        .format(&Hint::new(), source, &FormatOptions { enable_gapless: true, ..Default::default() }, &MetadataOptions::default())
        .ok()?
        .format;
    let track = format.tracks().iter().find(|track| track.codec_params.codec == CODEC_TYPE_AAC)?;
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default()).ok()?;
    let mut wav = vec![0; 44];
    let mut spec = None;
    let mut sample_buffer: Option<SampleBuffer<i16>> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(Error::IoError(error)) if error.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(_) => return None,
        };
        if packet.track_id() != track_id {
            continue;
        }
        let frame = decoder.decode(&packet).ok()?;
        let signal = *frame.spec();
        let channels = signal.channels.count();
        if !(1..=2).contains(&channels) || !(8_000..=96_000).contains(&signal.rate) {
            return None;
        }
        let format = (channels as u16, signal.rate);
        if *spec.get_or_insert(format) != format || wav.len() > 48 * 1024 * 1024 {
            return None;
        }
        if sample_buffer.as_ref().is_none_or(|buffer| buffer.capacity() < frame.capacity() * channels) {
            sample_buffer = Some(SampleBuffer::<i16>::new(frame.capacity() as u64, signal));
        }
        let samples = sample_buffer.as_mut()?;
        samples.copy_interleaved_ref(frame);
        wav.extend(samples.samples().iter().flat_map(|sample| sample.to_le_bytes()));
    }
    let (channels, sample_rate) = spec?;
    let block_align = channels * 2;
    let size = wav.len() as u32;
    wav[..4].copy_from_slice(b"RIFF");
    wav[4..8].copy_from_slice(&(size - 8).to_le_bytes());
    wav[8..16].copy_from_slice(b"WAVEfmt ");
    wav[16..20].copy_from_slice(&16u32.to_le_bytes());
    wav[20..22].copy_from_slice(&1u16.to_le_bytes());
    wav[22..24].copy_from_slice(&channels.to_le_bytes());
    wav[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    wav[28..32].copy_from_slice(&(sample_rate * u32::from(block_align)).to_le_bytes());
    wav[32..34].copy_from_slice(&block_align.to_le_bytes());
    wav[34..36].copy_from_slice(&16u16.to_le_bytes());
    wav[36..40].copy_from_slice(b"data");
    wav[40..44].copy_from_slice(&(size - 44).to_le_bytes());
    Some(wav)
}
