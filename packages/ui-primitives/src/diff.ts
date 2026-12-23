export interface DiffLine {
  kind: "same" | "remove" | "add";
  text: string;
  leftNum: number | null;
  rightNum: number | null;
}

export function computeLineDiff(current: string, reference: string): DiffLine[] {
  const a = current.replace(/\r\n/g, "\n").split("\n");
  const b = reference.replace(/\r\n/g, "\n").split("\n");
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array<number>(n + 1).fill(0),
  );
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i]![j] =
        a[i] === b[j]
          ? dp[i + 1]![j + 1]! + 1
          : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]!, leftNum: i + 1, rightNum: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: "remove", text: a[i]!, leftNum: i + 1, rightNum: null });
      i += 1;
    } else {
      out.push({ kind: "add", text: b[j]!, leftNum: null, rightNum: j + 1 });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ kind: "remove", text: a[i]!, leftNum: i + 1, rightNum: null });
    i += 1;
  }
  while (j < n) {
    out.push({ kind: "add", text: b[j]!, leftNum: null, rightNum: j + 1 });
    j += 1;
  }
  return out;
}
