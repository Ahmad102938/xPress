import { expect, it, vi } from "vitest";
import { checkMedia } from "./media";

const stream = {} as MediaStream;
const refuse = (name: string) => Object.assign(new Error(name), { name });

it("uses camera and microphone, or sound only, or says what is wrong", async () => {
  expect(await checkMedia({ getUserMedia: async () => stream })).toEqual({ stream, camera: true });
  const noCamera = vi
    .fn()
    .mockRejectedValueOnce(refuse("NotFoundError"))
    .mockResolvedValueOnce(stream);
  expect(await checkMedia({ getUserMedia: noCamera })).toEqual({ stream, camera: false });
  expect(
    await checkMedia({ getUserMedia: async () => Promise.reject(refuse("NotAllowedError")) }),
  ).toBe("blocked");
  expect(
    await checkMedia({ getUserMedia: async () => Promise.reject(refuse("NotFoundError")) }),
  ).toBe("none");
  expect(await checkMedia(undefined)).toBe("none");
});
