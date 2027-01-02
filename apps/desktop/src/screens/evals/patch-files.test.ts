import assert from "node:assert/strict";
import { test } from "node:test";

import { patchFiles } from "./patch-files.ts";

test("names each file, and what changed where there are no lines to show", () => {
  const diff = `diff --git a/release notes.md b/release notes.md
index 1a2b3c4..5d6e7f8 100644
--- a/release notes.md\t
+++ b/release notes.md\t
@@ -1 +1 @@
-Binary files are out
+Binary files are in
diff --git a/résumé.pdf b/résumé.pdf
new file mode 100644
index 0000000..5d6e7f8
Binary files /dev/null and b/résumé.pdf differ
diff --git a/run.sh b/run.sh
old mode 100644
new mode 100755
diff --git a/empty b/empty
new file mode 100644
index 0000000..e69de29
`;
  assert.deepEqual(
    patchFiles(diff).map(({ path, note }) => [path, note]),
    [
      ["release notes.md", undefined],
      ["résumé.pdf", "Binary file"],
      ["run.sh", "Only the file mode changed"],
      ["empty", undefined],
    ]
  );
});
