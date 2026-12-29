const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 26-character ULID. The time prefix sorts with `created_at`. */
export function createContactId(timestamp = Date.now()): string {
  let time = timestamp;
  const timeChars: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    timeChars.push(CROCKFORD[time % 32] ?? "0");
    time = Math.floor(time / 32);
  }
  timeChars.reverse();

  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let random = 0n;
  for (const byte of bytes) {
    random = (random << 8n) | BigInt(byte);
  }
  const randomChars: string[] = [];
  for (let index = 0; index < 16; index += 1) {
    randomChars.push(CROCKFORD[Number(random & 31n)] ?? "0");
    random >>= 5n;
  }
  randomChars.reverse();
  return timeChars.join("") + randomChars.join("");
}
