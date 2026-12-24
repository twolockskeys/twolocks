// Types for the twolocks package (engine API). Hex strings are 0x-prefixed.
export type Hex = `0x${string}`;
export type Action = "Drill" | "Send" | "SetLimit" | "ReplaceEveryday" | "BreakGlass" | "ReplaceBackup";

export interface KeySet { root: Hex; pubSeed: Hex; leaves: Hex[]; levels: Uint8Array[][] }
export function buildKeySet(seed: Uint8Array, chainId: number, account?: number, onProgress?: (done: number, total: number) => void): KeySet;
export function buildKeySetAsync(seed: Uint8Array, chainId: number, account?: number, onProgress?: (done: number, total: number) => void): Promise<KeySet>;
export function rawSign(seed: Uint8Array, chainId: number, account: number, index: number, digest: Hex, levels: Uint8Array[][]): { sig: Hex[]; path: Hex[] };
export function pubSeedOf(seed: Uint8Array, chainId: number, account?: number): Uint8Array;

export interface BackupFile { kind: "twolocks-backup"; v: number; chainId: number; account: number; seed: Hex; check: string; pubSeed: Hex; root: Hex; wallet?: Hex | null; made: string; practice?: boolean }
export const KIND: "twolocks-backup";
export function newSeed(): Hex;
export function checkOf(seed: Hex): string;
export function makeBackupFile(o: { seed: Hex; chainId: number; account?: number; wallet?: Hex | null; onProgress?: (done: number, total: number) => void }): { file: BackupFile; keySet: KeySet };
export function readBackupFile(input: string | BackupFile): BackupFile;

export interface Storage { read(): unknown; write(o: unknown): void }
export class Refusal extends Error { code: "REUSE" | "STALE" | "UNKNOWN_WALLET" | string }
export const RESTORE_SKIP: number;
export interface Ledger {
  register(o: { chainId: number; wallet: Hex; root: Hex }): void;
  signOnce(o: { seed: Uint8Array; chainId: number; wallet: Hex; root: Hex; levels: Uint8Array[][]; chainNext: number; action: Action; params: Hex; resendIndex?: number }): { index: number; sig: Hex[]; path: Hex[]; digest: Hex };
  restore(o: { chainId: number; wallet: Hex; root: Hex; chainNext: number }): { floor: number; skipped: number };
  status(o: { chainId: number; wallet: Hex; root: Hex; chainNext: number }): { known: boolean; floor: number; used: number; stale: boolean; next: number; left: number };
}
export function createLedger(storage: Storage): Ledger;
export function memoryStorage(init?: unknown): Storage;

export interface Check { id: string; name: string; finds: string; usesKey: boolean }
export interface CheckResult extends Check { result: "pass" | "fail" | "warn"; detail: string }
export const CHECKS: readonly Check[];
export const ONCHAIN: Check;
export const CANNOT: readonly string[];
export function localDrill(o: { backup: string | BackupFile; onchain: { chainId: number; root: Hex; pubSeed: Hex; nextIndex: number; lastDrill?: number | bigint | null; time?: number }; ledger?: unknown; vectors: unknown[]; onProgress?: (done: number, total: number) => void }): { ok: boolean; checks: CheckResult[]; cannot: readonly string[]; keysUsed: 0; lastDrillDays: number | null };
export function daysSince(ts: number | bigint | null | undefined, now?: number): number | null;

export const ACTIONS: readonly Action[];
export const ACTION: Readonly<Record<Action, number>>;
export const DOMAIN: Hex;
export function encodeParams(action: Action, p?: Record<string, unknown>): Hex;
export function digestOf(o: { chainId: number; wallet: Hex; index: number; root: Hex; action: Action; params: Hex }): Hex;

export const KEYS: number;
export const LEN: number;
export function sign(msgHash: Uint8Array, sk: Uint8Array[], leaf: number, pubSeed: Uint8Array): Hex[];
export function leafFromSig(msgHash: Uint8Array, sig: Hex[], pubSeed: Uint8Array, leaf: number): Uint8Array;
export function rootFrom(leaf: Uint8Array, index: number, path: Uint8Array[]): Uint8Array;
export function publicLeaf(sk: Uint8Array[], leaf: number, pubSeed: Uint8Array): Uint8Array;

export const CHAIN_ID: 4663;
export const RPCS: readonly string[];
export function publicClient(rpc?: string): unknown;
export function readWallet(client: unknown, wallet: Hex, tokens?: { symbol: string; address: Hex; decimals: number }[]): Promise<Record<string, unknown>>;
export const walletAbi: readonly unknown[];
export const factoryAbi: readonly unknown[];
export function fromHex(h: Hex): Uint8Array;
export function toHex(b: Uint8Array): Hex;
