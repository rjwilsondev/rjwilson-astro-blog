/** Clock for submission timestamps. Tests replace `now` and restore it. */
export const contactTime = {
  now(): Date {
    return new Date();
  },
};
