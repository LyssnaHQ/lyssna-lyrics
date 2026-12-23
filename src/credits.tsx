import { useContext, useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { UserRound } from "lucide-react";
import appleMusicAvatar from "./apple-music-avatar.webp?inline";
import { CREDIT_NAME_OVERRIDES, lookupDiscordUser, type DiscordIdentity } from "./discord-lookup";
import { readLyssnaAppleCredit, readLyssnaContributors, readLyssnaPendingAuthor } from "./lyssna-provider";
import type { Contributor, Lyrics, LyssnaContributor, LyssnaReviewer } from "./lyssna/types";
import { lyssnaProfileUrl, lyssnaSongUrl, openCreditSheet, SongSheetContext } from "./song-sheet";
import { unisonProfileUrl } from "./unison-profile";

function CreditAvatar({ url }: { url?: string }) {
  return url ? <img key={url} src={url} alt="" loading="lazy" referrerPolicy="no-referrer"
    onError={(event) => { event.currentTarget.hidden = true; }} /> : null;
}

function CreditPerson({ role, person, usernames }: { role: string; person: Contributor; usernames: boolean }) {
  const [identity, setIdentity] = useState<DiscordIdentity | null>(null);
  const override = CREDIT_NAME_OVERRIDES[person.id];
  const needsLookup = !person.avatar || (usernames && !override);
  useEffect(() => {
    if (!needsLookup) return;
    let active = true;
    void lookupDiscordUser(person.id).then((profile) => { if (active) setIdentity(profile); });
    return () => { active = false; };
  }, [person.id, needsLookup]);

  const account = identity?.username ?? person.discord;
  const creditName = usernames && account && account.toLowerCase() !== person.username.toLowerCase() ? account : person.username;
  const name = `@${(override ?? creditName).replace(/^@+/, "")}`;
  const avatar = person.avatar ?? identity?.avatarUrl;
  const profile = <>
    <CreditAvatar url={avatar} />
    <span className="lyssna-credit-name rainbow-text">{name}</span>
  </>;
  return <span className="lyssna-credit-person"><span className="rainbow-text">{role}</span>
    {person.url ? <a className="lyssna-credit-profile" href={person.url} target="_blank" rel="noopener noreferrer" title={name}>{profile}</a>
      : <span className="lyssna-credit-profile" title={name}>{profile}</span>}
  </span>;
}

export function LyricProviderCredit({ lyrics }: { lyrics: Lyrics }) {
  const open = useContext(SongSheetContext);
  const source = lyrics.source;
  const credit = lyrics.credit?.replace(/^Lyrics provided by\b:?\s*/i, "") || source;
  const via = /\s+(\(via [^()]+\))$/i.exec(credit);
  const provider = via ? credit.slice(0, via.index) : credit;
  const timing = lyrics.estimated_words ? (lyrics.estimated_lines ? "(+ estimated line and word timing)" : "(+ estimated word timing)")
    : lyrics.syllable_splits ? "(+ syllable splits)" : lyrics.split_words ? "(+ extra splits)" : "";
  const unison = lyrics.unison;
  const providerUrl = source === "lrc.red" ? "https://lrc.red/" : undefined;
  return <>
    <div><span className="rainbow-text">Lyrics provided by:</span>{" "}{providerUrl
      ? <a className="rainbow-text" href={providerUrl} target="_blank" rel="noopener noreferrer">{provider}</a>
      : <span className="rainbow-text">{provider}</span>}
      {via && <> <span className="lyssna-credit-suffix rainbow-text">{via[1]}</span></>}
      {timing && <> <span className="lyssna-credit-suffix rainbow-text">{timing}</span></>}
    </div>
    {unison && <div className="lyssna-community-credits">
      <span className="lyssna-credit-person"><span className="rainbow-text">Submitted by:</span>
        <a className="lyssna-credit-profile" href={unisonProfileUrl(unison.submitter.keyId)}
          aria-haspopup={open ? "dialog" : undefined} target="_blank" rel="noopener noreferrer"
          onClick={event => openCreditSheet(event, open, unison)}>
          <CreditAvatar url={unison.submitter.avatar} />
          <span className="lyssna-credit-name rainbow-text">{unison.submitter.displayName}</span>
        </a>
      </span>
    </div>}
  </>;
}

export function LyricCredits({ lyrics, expanded = false, discord = false, children }: {
  lyrics: Lyrics;
  expanded?: boolean;
  discord?: boolean;
  children?: ReactNode;
}) {
  const { maker, uploader } = lyrics.attribution ?? {};
  return (
    <div className={`lyric-source lyssna-provider-credits${expanded ? " expanded" : ""}`}>
      <LyricProviderCredit lyrics={lyrics} />
      {lyrics.lyssna ? <LyssnaContributors attribution={lyrics.lyssna} wordSynced={lyrics.timing_kind === "word"}
        refresh={lyrics.source === "Lyssna" && !lyrics.lyssna.pending} /> : (maker || uploader) && <div className="lyssna-community-credits">
        {maker && <CreditPerson key={`maker:${maker.id}`} role="Made by" person={maker} usernames={discord} />}
        {uploader && <CreditPerson key={`uploader:${uploader.id}`} role="Uploaded by" person={uploader} usernames={discord} />}
      </div>}
      {lyrics.lyssna?.pending && <div className="lyrics-curation-note rainbow-text">These lyrics have not yet been curated</div>}
      {children}
    </div>
  );
}

function LyssnaContributors({ attribution, wordSynced, refresh }: {
  attribution: NonNullable<Lyrics["lyssna"]>; wordSynced: boolean; refresh: boolean;
}) {
  const songUrl = lyssnaSongUrl(attribution.songId);
  const open = useContext(SongSheetContext);
  const pendingRevision = attribution.pending && !attribution.contributors.length ? attribution.revisionId : undefined;
  const [pendingAuthor, setPendingAuthor] = useState<{ revisionId: string; author: LyssnaContributor }>();
  useEffect(() => {
    if (!pendingRevision) return;
    let active = true;
    void readLyssnaPendingAuthor(pendingRevision).then(author => {
      if (active && author) setPendingAuthor({ revisionId: pendingRevision, author });
    });
    return () => { active = false; };
  }, [pendingRevision]);

  const [latest, setLatest] = useState<{ attribution: typeof attribution; people: LyssnaContributor[] }>();
  useEffect(() => {
    if (!refresh) return;
    let active = true;
    function update() {
      void readLyssnaContributors(attribution.songId).then(people => {
        if (active && people) setLatest({ attribution, people });
      });
    }
    update();
    window.addEventListener("focus", update);
    return () => {
      active = false;
      window.removeEventListener("focus", update);
    };
  }, [refresh, attribution]);

  const people = refresh && latest?.attribution === attribution ? latest.people : attribution.contributors;
  const timingShares = people.map(({ timing_share }) => timing_share);
  const contributorTiming = timingShares.reduce<number>((sum, share) => sum + (share ?? 0), 0);
  // Older lyrics responses omit Apple Music and round timing shares to two decimals.
  const hasRemainingTiming = timingShares.every(share => typeof share === "number" && Number.isFinite(share)) &&
    100 - contributorTiming > timingShares.length * 0.005 + 1e-8;
  const explicitApple = people.some(person => person.source === "apple_music");
  const revisionId = wordSynced && !explicitApple && hasRemainingTiming && !pendingRevision ? attribution.revisionId : undefined;
  const [appleCredit, setAppleCredit] = useState<{ revisionId: string; credited: boolean }>();
  useEffect(() => {
    if (!revisionId) return;
    let active = true;
    void readLyssnaAppleCredit(attribution.songId, revisionId).then(credited => {
      if (active) setAppleCredit({ revisionId, credited: credited ?? false });
    });
    return () => { active = false; };
  }, [attribution.songId, revisionId]);

  const openCredit = (event: MouseEvent<HTMLAnchorElement>) => openCreditSheet(event, open);
  const apple = !!songUrl && (explicitApple || (revisionId !== undefined && appleCredit?.revisionId === revisionId && appleCredit.credited));
  const ranked = pendingAuthor && pendingAuthor.revisionId === pendingRevision
    ? [pendingAuthor.author] : people.filter(person => person.source !== "apple_music").sort((left, right) => right.share - left.share);
  const contributorSlots = apple ? 4 : 5;
  const contributors = ranked.slice(0, contributorSlots);
  const creditedIds = new Set(ranked.map(person => person.user_id));
  const reviewerSlots = contributorSlots - (contributors.length ? 1 : 0);
  const reviewers: LyssnaReviewer[] = [];
  for (const person of attribution.reviewers ?? []) {
    if (reviewers.length >= reviewerSlots) break;
    if (!person?.user_id || !person.username || creditedIds.has(person.user_id)) continue;
    creditedIds.add(person.user_id);
    reviewers.push(person);
  }
  const avatarStack: (LyssnaContributor | LyssnaReviewer | "apple-music")[] =
    contributors.slice(0, contributorSlots - reviewers.length);
  if (apple) avatarStack.push("apple-music");
  avatarStack.splice(1, 0, ...reviewers);
  const named = contributors.filter(({ share, text_share, timing_share }, index) =>
    index === 0 || Math.max(share, text_share ?? 0, timing_share ?? 0) >= 30).slice(0, 2);
  const names = named.map(({ user_id, username }, index) => <span key={user_id ?? index}>
    {username ? <a className="lyssna-credit-profile" onClick={openCredit} href={songUrl ?? lyssnaProfileUrl(username)} target="_blank" rel="noopener noreferrer">
      <span className="lyssna-credit-name rainbow-text">{username}</span>
    </a> : <span className="rainbow-text">Deleted user</span>}
    {(index < named.length - 1 || apple) && <span className="rainbow-text">,</span>}
  </span>);
  if (apple) names.push(<span key="apple-music">
    <a className="lyssna-credit-profile" onClick={openCredit} href={songUrl} target="_blank" rel="noopener noreferrer">
      <span className="lyssna-credit-name rainbow-text">Apple Music (sync)</span>
    </a>
  </span>);
  const avatars = (
    <span className="lyssna-contributor-avatars">
      {avatarStack.map((person, index) => {
        const position = { "--avatar-layer": avatarStack.length - index } as CSSProperties;
        if (person === "apple-music") return <a key={person} className="lyssna-contributor-avatar" style={position}
          onClick={openCredit} href={songUrl} target="_blank" rel="noopener noreferrer" title="Apple Music sync" aria-label="Apple Music sync credit">
          <img src={appleMusicAvatar} alt="" />
        </a>;
        const { user_id, username, avatar_url } = person;
        const reviewer = reviewers.find(entry => entry === person);
        const count = reviewer?.reviews;
        const name = reviewer ? `Reviewed by ${username}${count ? ` (${count} review ${count === 1 ? "action" : "actions"})` : ""}`
          : username || "Deleted user";
        const avatar = <>
          <UserRound aria-hidden="true" />
          {username && avatar_url && <img key={avatar_url} src={avatar_url} alt="" loading="lazy" referrerPolicy="no-referrer"
            onError={(event) => { event.currentTarget.hidden = true; }} />}
        </>;
        return username
          ? <a key={user_id ?? index} className="lyssna-contributor-avatar" style={position} onClick={openCredit}
            href={(!reviewer && songUrl) || lyssnaProfileUrl(username)}
            target="_blank" rel="noopener noreferrer" title={name} aria-label={name}>{avatar}</a>
          : <span key={user_id ?? index} className="lyssna-contributor-avatar" style={position} role="img"
            title={name} aria-label={name}>{avatar}</span>;
      })}
    </span>
  );
  return (apple || contributors.length > 0) && <div className="lyssna-community-credits lyssna-contributors">
    <span className="rainbow-text">Contributors:</span>
    <span className="lyssna-contributor-lead">
      {avatars}
      {names[0]}
    </span>
    {names.slice(1)}
  </div>;
}
