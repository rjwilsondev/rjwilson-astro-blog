const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 26-character ULID. Time is the first 10 characters, so ids sort by creation time. */
export function createCommentId(
  timestamp = Date.now(),
  random?: Uint8Array,
): string {
  if (
    !Number.isInteger(timestamp) ||
    timestamp < 0 ||
    timestamp > 0xffffffffffff
  ) {
    throw new Error("Comment id time is out of range.");
  }
  const bytes = random ?? crypto.getRandomValues(new Uint8Array(10));
  if (bytes.length !== 10) {
    throw new Error("Comment id randomness must be 10 bytes.");
  }

  let time = timestamp;
  const timeChars = new Array<string>(10);
  for (let index = 9; index >= 0; index -= 1) {
    timeChars[index] = CROCKFORD[time % 32] ?? "0";
    time = Math.floor(time / 32);
  }

  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  const randomChars = new Array<string>(16);
  for (let index = 15; index >= 0; index -= 1) {
    randomChars[index] = CROCKFORD[Number(value & 31n)] ?? "0";
    value >>= 5n;
  }
  return timeChars.join("") + randomChars.join("");
}
