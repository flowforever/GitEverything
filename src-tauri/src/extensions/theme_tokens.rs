//! Declarative theme resource color validation. No paths, URLs, CSS syntax,
//! execution, or app data access. Host-owned neutral bases/semantic colors.
fn color(value: &str) -> Option<[u8; 3]> {
    let b = value.as_bytes();
    if b.len() != 7 || b[0] != b'#'
        || !b[1..].iter().all(|c| c.is_ascii_digit() || (b'A'..=b'F').contains(c)) {
        return None;
    }
    Some([
        u8::from_str_radix(&value[1..3], 16).ok()?,
        u8::from_str_radix(&value[3..5], 16).ok()?,
        u8::from_str_radix(&value[5..7], 16).ok()?,
    ])
}
fn luminance(c: [u8; 3]) -> f64 {
    let linear = |n: u8| {
        let v = f64::from(n) / 255.;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2])
}
fn contrast(a: [u8; 3], b: [u8; 3]) -> f64 {
    let (a, b) = (luminance(a), luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}
pub(super) fn valid_palette(mode: &str, primary: &str, foreground: &str, accent: &str, ring: &str) -> bool {
    let (Some(primary), Some(foreground), Some(accent), Some(ring)) =
        (color(primary), color(foreground), color(accent), color(ring)) else { return false };
    // Conservative envelope includes the host's Classic surfaces, floating
    // rails and raised dark workspace (the theme itself cannot alter these).
    let (surfaces, ink): (&[[u8; 3]], [u8; 3]) = match mode {
        "light" => (&[[255, 255, 255], [242, 242, 242], [229, 229, 229]], [38, 38, 38]),
        "dark" => (&[[12, 12, 12], [28, 28, 28], [48, 52, 60]], [245, 245, 245]),
        _ => return false,
    };
    // Text AA plus a small conservative margin; ring non-text contrast.
    contrast(primary, foreground) >= 4.55
        && contrast(accent, ink) >= 4.55
        && contrast(primary, accent) >= 4.55
        && contrast(ring, accent) >= 3.05
        && surfaces.iter().all(|surface| contrast(primary, *surface) >= 4.55 && contrast(ring, *surface) >= 3.05)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_light_and_dark_canonical_palettes_only() {
        assert!(valid_palette("light","#24518B","#FFFFFF","#E4EFFA","#376DA1"));
        assert!(valid_palette("dark","#B3D4FF","#111827","#25354A","#9BC9F8"));
        for color in ["#123","#abcdef","#FFFFFFFF","url(https://x)","#123456;","#FF00FF\n","var(--primary)","rgb(0,0,0)"] {
            assert!(!valid_palette("light",color,"#FFFFFF","#E4EFFA","#376DA1"));
        }
    }
    #[test]
    fn low_contrast_and_foreign_modes_fail_closed() {
        assert!(!valid_palette("light","#24518B","#24518B","#E4EFFA","#376DA1"));
        assert!(!valid_palette("light","#EEEEEE","#000000","#E4EFFA","#376DA1"));
        assert!(!valid_palette("light","#24518B","#FFFFFF","#222222","#376DA1"));
        assert!(!valid_palette("dark","#B3D4FF","#111827","#25354A","#181818"));
        assert!(!valid_palette("system","#24518B","#FFFFFF","#E4EFFA","#376DA1"));
    }
}
