import { describeCommand } from "./describe-command"

declare const test: (name: string, run: () => void) => void
declare const expect: (value: unknown) => { toBe(expected: unknown): void; toBeNull(): void; toContain(expected: string): void }

const past = (command: string) => describeCommand(command)?.past ?? null

test("a command a developer would read stays as it is", () => {
  for (const command of ["git status --short", "pnpm test -- --watch", "cat README.md", "rg TODO src | head", "python3 build.py", "make && make install"]) {
    expect(past(command)).toBeNull()
  }
  // Long, but about code: its own first words say more than a guess would.
  expect(past(`grep -rn "${"x".repeat(100)}" src/app.ts && sed -n 1,20p src/app.ts`)).toBeNull()
})

test("an inline script is named by the documents it touches", () => {
  expect(past("python3 - <<'PY'\nimport csv\nrows=list(csv.DictReader(open('cafe/till-export.csv',encoding='utf-8-sig')))\nPY")).toBe("Read till-export.csv")
  expect(past("python3 - <<'PY'\nwb=load_workbook('out/Q4 sales.xlsx')\nwb.save('out/report.xlsx')\nPY")).toContain("Worked on")
  expect(describeCommand("python3 - <<'PY'\nDocument().save('brief.docx')\nPY")?.present).toBe("Working on brief.docx")
})

test("a script that names no document makes no claim about one", () => {
  expect(past("python3 - <<'PY'\nprint(1+1)\nPY")).toBe("Ran a short script")
  expect(past("cat > /tmp/build.py <<'PY'\nimport json\nPY")).toBe("Ran a short script")
  expect(past("cat > scripts/build.py <<'PY'\nimport json\nPY")).toBe("Wrote build.py")
})

test("scratch copies are not the person's files", () => {
  expect(past("python3 - <<'PY'\nload_workbook('/tmp/check/test.xlsx')\nPY")).toBe("Ran a short script")
})

test("installs, conversions and long reads", () => {
  expect(past("python3 -m pip install --quiet openpyxl python-docx python-pptx pillow")).toBe("Installed openpyxl, python-docx and 2 more")
  expect(past("mkdir -p /tmp/v && soffice --headless --convert-to pdf --outdir /tmp/v cafe/deck.pptx >/tmp/lo.log 2>&1")).toBe("Checked how deck.pptx looks")
  expect(past("pdftoppm -png -r 120 /tmp/v/brief.pdf /tmp/v/brief")).toBe("Looked over the finished pages")
  expect(past("printf '%s\\n' '--- costs ---' && cat cafe/costs.txt && cat cafe/customer-comments.txt && sed -n '1,15p' cafe/till-export.csv")).toBe("Looked through costs.txt, customer-comments.txt and 1 more")
})
