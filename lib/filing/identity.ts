// Decides which filing name an artist (or composer) goes under. Pure; see rules.md.

import givenNames from "../../data/given-names.json";
import type { FilingInput, Identity } from "../types";
import {
  displayName,
  dropLeadingThe,
  fileAsFiling,
  hasLatin,
  isVariousName,
  personFiling,
  phraseFiling,
  sameNameLoosely,
  sharedWords,
  sortKey,
} from "./normalize";

export const VARIOUS: Identity = {
  key: "various",
  display: "Various",
  rule: "Various artists: filed at V, by title",
};

type Ctx = Pick<FilingInput, "artists" | "exceptions">;

/** Names that are clearly groups even when Discogs lists no members. */
const ENSEMBLE =
  /\b(orchestra|orchester|ensemble|gamelan|band|quartet|quintet|trio|choir|chorus|crew|collective|connection|group|singers|players|sound system|electronics)\b|&/i;

const GIVEN_NAMES = new Set(givenNames.names);

/** "Ben Blohowiak": exactly two words, no hyphens, the first a common given name. */
function looksPersonal(name: string): boolean {
  const words = displayName(name).split(/\s+/);
  return words.length === 2 && !/\p{Pd}/u.test(name) && GIVEN_NAMES.has(sortKey(words[0]));
}

/** Worth asking about: any two-word name, or a longer one that starts with a common given name. */
function couldBePerson(name: string): boolean {
  const shown = displayName(name);
  return shown.split(/\s+/).length === 2 || GIVEN_NAMES.has(sortKey(shown).split(" ")[0]);
}

function fromException(id: number, ctx: Ctx, seen: Set<number>): Identity | null {
  const ex = ctx.exceptions.artists[String(id)];
  if (!ex) return null;
  if (ex.fileAs) {
    return { ...fileAsFiling(ex.fileAs), rule: `exception: ${ex.why ?? `file as "${ex.fileAs}"`}` };
  }
  if (ex.fileWith !== undefined && !seen.has(ex.fileWith)) {
    const target = ctx.artists.get(ex.fileWith);
    const name = target?.name ?? ctx.exceptions.artists[String(ex.fileWith)]?.name;
    if (!name) return null;
    const inner = artistIdentity(ex.fileWith, name, ctx, new Set([...seen, id]));
    return { ...inner, rule: `exception: ${ex.why ?? `files with ${inner.display}`}` };
  }
  return null;
}

/** A person known only by name (a composer, or a band's leader): surname rule plus exceptions. */
export function personIdentity(id: number, name: string, ctx: Ctx, rule: string): Identity {
  return fromException(id, ctx, new Set([id])) ?? { ...personFiling(name), rule };
}

/** "Admiral Dele Abiodun & His Top Hitters Band": a leader named in the band name itself. */
function leaderFromName(groupName: string): string | null {
  const m = displayName(groupName).match(/^(.+?)\s+(?:&|and|with)\s+(?:his|her|their)\s/i);
  if (!m || /^the\s/i.test(m[1]) || !m[1].includes(" ")) return null;
  return m[1];
}

/** The band is named after a member: "Roy Ayers Ubiquity", "Captain Beefheart & His Magic Band". */
function leader(groupName: string, members: { id: number; name: string }[]) {
  const group = sortKey(dropLeadingThe(displayName(groupName)));
  return [...members]
    .sort((a, b) => b.name.length - a.name.length)
    .find((m) => {
      const member = sortKey(displayName(m.name));
      return member.includes(" ") && (group === member || group.startsWith(member + " "));
    });
}

export function artistIdentity(
  id: number,
  creditedName: string,
  ctx: Ctx,
  seen: Set<number> = new Set([id]),
): Identity {
  const identity = decide(id, creditedName, ctx, seen);
  // An exception on file means the collector already decided; nothing left to review.
  return ctx.exceptions.artists[String(id)] && identity.review ? { ...identity, review: undefined } : identity;
}

function decide(id: number, creditedName: string, ctx: Ctx, seen: Set<number>): Identity {
  const exception = fromException(id, ctx, seen);
  if (exception) return exception;
  if (isVariousName(creditedName)) return VARIOUS;

  const kind = ctx.exceptions.artists[String(id)]?.kind;
  const known = ctx.artists.get(id);
  const facts = known && kind ? { ...known, kind } : known;
  if (!facts && kind) {
    const filing = kind === "person" ? personFiling(creditedName) : phraseFiling(creditedName);
    return { ...filing, rule: `exception: ${ctx.exceptions.artists[String(id)].why ?? kind}` };
  }
  if (!facts) {
    return {
      ...phraseFiling(creditedName),
      rule: "filed as written for now",
      provisional: "artist not looked up on Discogs yet",
    };
  }

  if (facts.kind === "group") {
    const lead = leader(facts.name, facts.members);
    if (lead && !seen.has(lead.id)) {
      const leadFacts = ctx.artists.get(lead.id);
      const inner = leadFacts
        ? artistIdentity(lead.id, leadFacts.name, ctx, new Set([...seen, lead.id]))
        : personIdentity(lead.id, lead.name, ctx, "person, by surname");
      return { ...inner, rule: `band named after its leader: files with ${inner.display}` };
    }
    const named = leaderFromName(facts.name);
    if (named) {
      return { ...personFiling(named), rule: `band named after its leader: files with ${personFiling(named).display}` };
    }
    return { ...phraseFiling(facts.name), rule: "group: files under its own name" };
  }

  if (facts.kind === "person") {
    const real = facts.realname;
    // A project name shares no word with the real name (Model 500 / Juan Atkins). One that does
    // is still the person's own name (Alice Coltrane née McLeod, David Bowie / David Jones, Prince).
    if (real && !sameNameLoosely(real, facts.name) && sharedWords(real, facts.name).length === 0) {
      const self = facts.aliases.find((a) => sameNameLoosely(a.name, real));
      if (self && !seen.has(self.id)) {
        const inner = personIdentity(self.id, self.name, ctx, "person, by surname");
        const own = phraseFiling(facts.name); // a project name files as written: Grouper at G
        return {
          ...inner,
          rule: `solo project of ${displayName(self.name)}: files with ${inner.display}`,
          ownName: {
            ...own,
            rule: `solo project of ${displayName(self.name)}, but the only one of their names you have, so it files under its own name`,
          },
        };
      }
    }
    const filing = personFiling(facts.name);
    const inverted = filing.display.includes(",");
    return {
      ...filing,
      rule: inverted ? "person, by surname" : "person, by stage name",
      review:
        real && inverted && hasLatin(real) && sharedWords(real, facts.name).length === 0
          ? `${displayName(facts.name)}: stage name? Discogs real name is ${real}; filed by "surname" ${filing.display.split(",")[0]}`
          : undefined,
    };
  }

  const named = leaderFromName(facts.name);
  if (named) {
    return { ...personFiling(named), rule: `band named after its leader: files with ${personFiling(named).display}` };
  }
  const phrase = phraseFiling(facts.name);
  if (personFiling(facts.name).key === phrase.key) return { ...phrase, rule: "files as written" };
  if (ENSEMBLE.test(facts.name)) return { ...phrase, rule: "group: files under its own name" };
  if (looksPersonal(facts.name)) {
    const filing = personFiling(facts.name);
    return {
      ...filing,
      rule: "treated as a person, by surname: name looks personal",
      review: `${displayName(facts.name)}: Discogs doesn't say whether this is a person or a group; treated as a person: name looks personal`,
    };
  }
  return {
    ...phrase,
    rule: "filed as written",
    review: couldBePerson(facts.name)
      ? `${displayName(facts.name)}: Discogs doesn't say whether this is a person or a group; filed as written`
      : undefined,
  };
}
