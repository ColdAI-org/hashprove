-- Copyright 2026 Anthropic PBC
-- SPDX-License-Identifier: Apache-2.0
/- `lower SEALED DIGEST FOLDER [spec=FILE] [served=FILE name=JUDGE]` writes the programs of FV.lower, for a file that "klv seal" wrote, the digest that it printed, and the spec, if it was kept with one.
   It also writes FOLDER/plan, with the sealed file's note, the digests of the sources and of all four files and a judge's numbers, and prints its digest for main's plan=.
   The plans of a twin's file (by "klo seal", with FV.lowerTwin) and a judge's have other first lines.
   With the word "toy" it takes only klt's files, of which the guarantee says nothing, since KL.Entry.keep doesn't write them. -/
import FV.Lower
import FV.Lower.Judge
import FV.Lower.Note
import FV.Lower.Twin
import FV.Sources
import KL.Main
open KL KL.Shell

/-- Checksums of all definitions under these, here and in ../lean, and the marks of klv and klo. -/
example : [checksum% FV.lower, checksum% FV.lowerTwin, checksum% FV.lowerJudge, FV.Note.mark, FV.Note.twinMark] = ["16664874762803081054", "6520822400312837870", "8059052028861321635", "1848485122094044509", "6532236323112095740"] := rfl

def hexOf (a : ByteArray) : String := Main.hex a.toList
def digestOf (a : ByteArray) : String := hexOf (Hash.blake false a)

def written (folder kind line note : String) (files : List (String × ByteArray)) : IO UInt32 := do
  let plan := s!"{FV.sources}  sources{kind}\n" ++ String.join (files.map fun f => s!"{digestOf f.2}  {f.1}\n") ++ s!"{line}\n{note}\n"
  IO.FS.createDirAll folder
  for (file, bytes) in files ++ [("plan", plan.toUTF8)] do write s!"{folder}/{file}" bytes
  IO.println s!"{note}\nplan={digestOf plan.toUTF8}"
  return 0

def lowerFile (path digest folder : String) (words : List String) (toy : Bool) : IO UInt32 := do
  let l ← keyed ["spec", "served", "name"] words; let opt := (l.lookup ·)
  let (sealed, statement) := (← Shell.read path, ← (opt "spec").mapM text)
  let note := Entry.noteOf sealed
  unless digestOf sealed = digest do wrong s!"{path} has another digest"
  let twin := note.startsWith s!"{if toy then "TOY " else ""}twin, build {FV.Note.twinMark},"
  let judge := statement.filter fun a => 0 < (Says.Judging.ofText a).length  -- as in KL.Main.keeping
  let build := if toy then "TOY " ++ FV.Note.mark else if judge.isSome then Entry.Judge.marked FV.Note.mark else FV.Note.mark
  unless if twin then statement = none else Entry.fits none build note ∧ Entry.checked note = Entry.label statement do
    wrong s!"{path} wasn't kept by this build of {if toy then "klt" else "klv"}, or with this spec"
  let some papers := (Klv.readKept sealed).map (·.papers) | wrong s!"{path} can't be read"
  unless if twin then papers.model.sealedAs.isSome else FV.Note.sealed note ∧ papers.root ≠ [] do wrong s!"{path} hasn't been sealed"
  let (kind, more) ← if twin then pure (", for a twin", s!"oindex {Main.hex (papers.model.sealedAs.getD [])}, ") else if let some a := judge then
      unless papers.lists.isEmpty do refuse "a judge takes whole slots"
      let (served, name) := (← text (← Main.needed opt "served"), ← Main.needed opt "name")
      let sizes (key : Dsl.Value) := ["length", "slots"].map key.field  -- as in KL.Main.judging
      unless (Dsl.readKey served).toOption.map (sizes <| ·.2.1.field "judge_key") = (Dsl.readKey a).toOption.map (sizes ·.2.2) do refuse "spec= isn't at the judge_key of served="
      let some x := (Entry.Judge.names (← Main.servedIn served) a name).bind (FV.lowerJudge sealed a) | refuse "the served spec has another Judge of this name, or none"
      pure (", for a judge", s!"asks {hexOf x}, served {Dsl.fileDigest served}, name {name}, ")
    else pure ("", "")
  match if twin then FV.lowerTwin sealed else FV.lower sealed with
  | .error why => refuse why
  | .ok programs =>
    let rows := papers.terms.upTo papers.terms.rows  -- for the client's rule; scores has a bit for each listed score
    IO.println s!"{path} is trusted: it is worth one's own {if Main.fromText note then "emit (its programs are said to be from the text)" else "keep"} and seal, or its publisher, who must not be the prover"
    written folder kind s!"{digest}  sealed, {more}{if twin then 2 ^ 42 - 1 else papers.scores % 2 ^ 42} scores, {rows} rows" note
      [("weights.program", programs.weights), ("safeguard.program", programs.safeguard), ("batch.program", programs.batch)]

def run (args : List String) : IO UInt32 := match Main.parted args with
  | (words, [path, digest, folder]) => lowerFile path digest folder words false
  | (words, [path, digest, folder, "toy"]) => lowerFile path digest folder words true
  | _ => wrong "usage: lower SEALED DIGEST FOLDER [spec= served= name=] [toy]"

def main (args : List String) : IO UInt32 := do IO.Process.forceExit (← start run args).toUInt8
