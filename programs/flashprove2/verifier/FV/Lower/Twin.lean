-- Copyright 2026 Anthropic PBC
-- SPDX-License-Identifier: Apache-2.0
/- From the file that "klo seal" writes for a twin to the programs of twin.rs. -/
import KL.BondMain
import FV.Lower
namespace FV

/-- A twin's batch has one slot, and neither an index nor a layout. -/
def lowerTwin (sealed : ByteArray) : Except String Programs :=
  if (KL.Klv.readKept sealed).all fun k => k.papers.root.isEmpty && k.papers.lists.isEmpty && k.papers.slots = 1 then lower sealed else throw "not a twin's file"

/-- klo's checksum of its definitions. -/
def Note.twinMark : String := KL.Bond.built.sum
end FV
