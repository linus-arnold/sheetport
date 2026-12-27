import { expect, test } from "vitest";
import { remainingTime } from "./remaining";

test("schätzt die Restzeit aus dem Tempo der letzten Produkte", () => {
  let time = 0;
  const remaining = remainingTime(100, () => time);
  const after = (done: number, ms: number) => {
    time += ms;
    return remaining.finished(done);
  };
  for (let done = 1; done <= 4; done++) expect(after(done, 10_000)).toBeNull();
  expect(after(5, 10_000)).toBe(950_000);
  let last: number | null = null;
  for (let done = 6; done <= 30; done++) last = after(done, 1000);
  expect(last).toBe(70_000);
});
