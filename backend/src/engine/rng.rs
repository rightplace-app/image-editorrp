//! Uniform noise for `grain`. Core used `rand::thread_rng().gen::<f64>()`
//! (ChaCha12 seeded by the OS, 53-bit uniform in [0, 1)). Here a xoshiro256++
//! generator seeded from the guest's random source gives the same
//! distribution; grain is random either way, so outputs are not comparable
//! pixel by pixel, only statistically.

pub struct Rng {
    s: [u64; 4],
}

impl Rng {
    pub fn from_guest() -> Self {
        let mut seed = [0u8; 32];
        fill(&mut seed);
        let mut s = [0u64; 4];
        for (i, chunk) in seed.chunks_exact(8).enumerate() {
            s[i] = u64::from_le_bytes(chunk.try_into().unwrap_or([0; 8]));
        }
        if s == [0; 4] {
            s[0] = 0x9E37_79B9_7F4A_7C15;
        }
        Self { s }
    }

    fn next_u64(&mut self) -> u64 {
        let result = self.s[0].wrapping_add(self.s[3]).rotate_left(23).wrapping_add(self.s[0]);
        let t = self.s[1] << 17;
        self.s[2] ^= self.s[0];
        self.s[3] ^= self.s[1];
        self.s[1] ^= self.s[2];
        self.s[0] ^= self.s[3];
        self.s[2] ^= t;
        self.s[3] = self.s[3].rotate_left(45);
        result
    }

    /// `rand`'s `Standard` f64: the top 53 bits scaled into [0, 1).
    pub fn next_f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 * (1.0 / (1u64 << 53) as f64)
    }
}

fn fill(bytes: &mut [u8]) {
    rp_applet_guest::random_fill(bytes);
}
