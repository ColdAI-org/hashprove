-- Copyright 2026 Anthropic PBC
-- SPDX-License-Identifier: Apache-2.0
/- Tests of the note behind a kept file. Exe/Lower.lean pins the mark. -/
import KL.Main
namespace FV.Note

/-- A checksum of KL's definitions. The files of toys and of judges have a word before it. -/
def mark : String := KL.Main.Built.sum
/-- "klv seal" ends the note with the IDs of the three indexes (KL.Entry.onceNote), where "klv keep" ends it with a count. -/
def sealed (note : String) : Bool := ((note.splitOn ", ").reverse.take 3).map (·.splitOn " " |>.headD "") = ["index", "gindex", "oindex"]
end FV.Note
