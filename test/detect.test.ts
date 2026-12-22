import { describe, expect, test } from "bun:test";
import { detect } from "../src/detect";
import { samples } from "./samples";

describe("detect", () => {
	test.each(
		samples.map((sample) => [`${sample.type}: ${sample.name}`, sample]),
	)("%s", (_, { type, alternative, source }) => {
		expect(detect(source)).toEqual(
			alternative ? { type, alternative } : { type },
		);
	});
});
