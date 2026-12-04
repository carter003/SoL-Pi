/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
 * SPDX-License-Identifier: MIT
 */
import {
	FAILURE_SIGNAL,
	isRecord,
	MAX_EVIDENCE_ITEMS,
	MAX_QUOTE_CHARS,
	REDUCER_RECEIPT_SCHEMA,
	recordValue,
	sha256,
} from "./config.ts";

export type EvidenceKind = "fatal" | "failure" | "warning" | "target" | "summary";

export interface VerifiedEvidence {
	readonly kind: EvidenceKind;
	readonly line: number | undefined;
	readonly quote: string;
	readonly quoteSha256: string;
}

export interface ValidatedReceipt {
	readonly status: "success" | "failure";
	readonly uncertain: boolean;
	readonly evidence: readonly VerifiedEvidence[];
}

export type ReceiptValidation =
	| { readonly ok: true; readonly value: ValidatedReceipt }
	| { readonly ok: false; readonly reason: string };

function lineNumberOf(body: string, quote: string): number | undefined {
	const index = body.indexOf(quote);
	if (index < 0) return undefined;
	let line = 1;
	for (let cursor = 0; cursor < index; cursor++) {
		if (body.charCodeAt(cursor) === 10) line++;
	}
	return line;
}

/**
 * Verify schema, source hash, observed status and exact quotes. Authentic
 * quotes do not prove completeness or the correctness of model-assigned kinds.
 */
export function validateReceipt(
	raw: string,
	sourceSha256: string,
	body: string,
	isError: boolean,
): ReceiptValidation {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw) as unknown;
	} catch {
		return { ok: false, reason: "invalid-json" };
	}
	const evidenceValue = recordValue(parsed, "evidence");
	const expectedStatus = isError ? "failure" : "success";
	if (
		!isRecord(parsed) ||
		parsed.schema !== REDUCER_RECEIPT_SCHEMA ||
		parsed.source_sha256 !== sourceSha256 ||
		parsed.status !== expectedStatus ||
		typeof parsed.uncertain !== "boolean" ||
		!Array.isArray(evidenceValue) ||
		evidenceValue.length > MAX_EVIDENCE_ITEMS
	) {
		return { ok: false, reason: "schema-mismatch" };
	}
	const allowedKinds = new Set<EvidenceKind>(["fatal", "failure", "warning", "target", "summary"]);
	const evidence: VerifiedEvidence[] = [];
	const seen = new Set<string>();
	for (const item of evidenceValue) {
		const kind = recordValue(item, "kind");
		const quote = recordValue(item, "quote");
		if (
			typeof kind !== "string" ||
			!allowedKinds.has(kind as EvidenceKind) ||
			typeof quote !== "string" ||
			quote.length < 1 ||
			quote.length > MAX_QUOTE_CHARS ||
			!body.includes(quote)
		) {
			return { ok: false, reason: "unverifiable-quote" };
		}
		const evidenceKind = kind as EvidenceKind;
		const key = `${evidenceKind}\0${quote}`;
		if (seen.has(key)) continue;
		seen.add(key);
		evidence.push({
			kind: evidenceKind,
			line: lineNumberOf(body, quote),
			quote,
			quoteSha256: sha256(quote),
		});
	}
	// A failing log that reads as a failure must carry failure evidence, or the
	// receipt would let a real failure through as a clean summary.
	if (
		isError &&
		FAILURE_SIGNAL.test(body) &&
		!evidence.some((item) => item.kind === "fatal" || item.kind === "failure")
	) {
		return { ok: false, reason: "missing-failure-evidence" };
	}
	return { ok: true, value: { status: expectedStatus, uncertain: parsed.uncertain, evidence } };
}

