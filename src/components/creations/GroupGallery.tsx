import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useApi } from "../../services/api";
import CreationStatusChip, { type CreationStatus } from "./CreationStatusChip";
import { trackToPolylinePoints } from "../games/trackMakerModel";
import { groupByPremise } from "./galleryPremise";

// Phase 0 — group-scoped gallery of kid creations. Read path is GET
// /creations?courseId= (server enforces group membership + visibility: shared/
// complete to the group, plus the viewer's own drafts). Adults (canEncourage)
// get a text-free "give a boost"; kids get "play". No kid-to-kid comments.
// For kids, same-premise challenges (same game + rule combo) share one card
// with a "See all N like this" toggle so the gallery stays easy to scan
// (#682). Adults see every card, so each one keeps its own boost button.

type GalleryCreation = {
  id: string;
  type: string;
  title: string | null;
  status: CreationStatus;
  encouragements: number;
  authorId: string;
  authorName: string | null;
  /** Present for race_track / sound_duet thumbnails and Data Dash rules. */
  content?: unknown;
};

/** Playable creation types share the /student/challenge/:id player route. */
const PLAYABLE_TYPES = new Set([
  "data_dash_challenge",
  "race_track",
  "sound_duet",
]);

function DuetCover({ content }: { content: unknown }) {
  const poses: Record<string, string> = {
    sideBySide: "🧍🧍",
    highFive: "🙌",
    backToBack: "🔄",
  };
  let icon = "🎙️";
  try {
    const pose = (content as { coverPose?: string } | null)?.coverPose;
    if (pose && poses[pose]) icon = poses[pose];
  } catch {
    icon = "🎙️";
  }
  return (
    <span className="text-2xl" aria-hidden>
      {icon}
    </span>
  );
}

/**
 * Mini track thumbnail for race_track cards. Any malformed/missing content
 * yields no points, so we fall back to 🏍️ — the card must NEVER crash on a
 * race_track creation, whatever its content looks like.
 */
function RaceTrackThumb({ content }: { content: unknown }) {
  let points = "";
  try {
    const c = content as {
      grid?: { w?: number; h?: number };
      pieces?: unknown[];
    } | null;
    if (
      c &&
      typeof c.grid?.w === "number" &&
      typeof c.grid?.h === "number" &&
      Array.isArray(c.pieces)
    ) {
      points = trackToPolylinePoints(
        c as Parameters<typeof trackToPolylinePoints>[0],
        48,
      );
    }
  } catch {
    points = "";
  }
  if (!points) {
    return (
      <span className="text-2xl" aria-hidden>
        🏍️
      </span>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="w-12 h-12" aria-hidden>
      <polyline
        points={points}
        fill="none"
        stroke="#475569"
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * One card for several same-premise creations. Collapsed, it shows the newest
 * card on a small stack. DOM order is first card -> toggle -> the other cards,
 * so after opening, Tab moves from the toggle straight into the cards it showed.
 */
function LikeThisGroup({
  items,
  renderCard,
}: {
  items: GalleryCreation[];
  renderCard: (c: GalleryCreation) => ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [first, ...rest] = items;
  const cardGrid = "grid sm:grid-cols-2 lg:grid-cols-3 gap-4";

  return (
    <div
      className={
        open
          ? "col-span-full flex flex-col gap-3 rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50 p-3"
          : "flex flex-col gap-3"
      }
    >
      <div className={open ? cardGrid : "relative"}>
        {!open && (
          <>
            <div
              aria-hidden
              className="absolute inset-0 translate-x-2 translate-y-2 rounded-xl border border-gray-200 bg-gray-50"
            />
            <div
              aria-hidden
              className="absolute inset-0 translate-x-1 translate-y-1 rounded-xl border border-gray-200 bg-white"
            />
          </>
        )}
        <div className="relative grid">{renderCard(first)}</div>
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="min-h-[44px] self-start rounded-full border-2 border-sky-300 bg-white px-4 py-2 font-semibold text-sky-900 hover:bg-sky-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <span aria-hidden className="mr-1">
          {open ? "🔼" : "🃏"}
        </span>
        {open
          ? t("galleryLikeThis.showLess")
          : t("galleryLikeThis.showAll", { count: items.length })}
      </button>
      {/* Tailwind display utilities override [hidden], so the grid class is open-only. */}
      <div
        id={panelId}
        role="group"
        aria-label={t("galleryLikeThis.groupLabel")}
        hidden={!open}
        className={open ? cardGrid : undefined}
      >
        {open &&
          rest.map((c) => (
            <div key={c.id} className="relative grid">
              {renderCard(c)}
            </div>
          ))}
      </div>
    </div>
  );
}

export default function GroupGallery({
  courseId,
  canEncourage,
}: {
  courseId: string;
  canEncourage: boolean;
}) {
  const { t } = useTranslation();
  const api = useApi();
  const [items, setItems] = useState<GalleryCreation[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const groups = useMemo(
    () =>
      canEncourage
        ? items.map((c) => ({ key: c.id, items: [c] }))
        : groupByPremise(items),
    [items, canEncourage],
  );

  useEffect(() => {
    if (!courseId) return;
    api
      .get(`/creations?courseId=${courseId}`)
      .then((res: unknown) => {
        setItems((Array.isArray(res) ? res : []) as GalleryCreation[]);
        setState("ready");
      })
      .catch(() => setState("error"));
  }, [api, courseId]);

  const encourage = async (id: string) => {
    try {
      const res = (await api.post(`/creations/${id}/encourage`, {})) as {
        encouragements: number;
      };
      setItems((prev) =>
        prev.map((c) =>
          c.id === id ? { ...c, encouragements: res.encouragements } : c,
        ),
      );
    } catch {
      // error toast handled by useApi
    }
  };

  if (state === "loading")
    return (
      <div className="p-6 text-center text-gray-500">
        {t("gallery.loading")}
      </div>
    );
  if (state === "error")
    return (
      <div className="p-6 text-center text-gray-600">{t("gallery.error")}</div>
    );
  if (items.length === 0)
    return (
      <div className="p-6 text-center text-gray-600">{t("gallery.empty")}</div>
    );

  const renderCard = (c: GalleryCreation) => (
    <article
      key={c.id}
      className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {c.type === "race_track" && <RaceTrackThumb content={c.content} />}
          {c.type === "sound_duet" && <DuetCover content={c.content} />}
          <h3 className="font-semibold text-brightboost-navy">
            {c.title || t("gallery.untitled")}
          </h3>
        </div>
        <CreationStatusChip status={c.status} />
      </div>
      <p className="text-xs text-gray-500">
        {c.authorName
          ? t("gallery.by", { name: c.authorName })
          : t("gallery.byClassmate")}
      </p>
      <div className="mt-auto flex items-center justify-between pt-2">
        <span
          className="text-sm text-amber-700"
          aria-label={t("gallery.boosts")}
        >
          ⭐ {c.encouragements}
        </span>
        {canEncourage ? (
          <button
            type="button"
            onClick={() => encourage(c.id)}
            className="px-3 py-1.5 text-sm rounded-md bg-amber-500 text-white font-semibold hover:bg-amber-600"
          >
            {t("gallery.giveBoost")}
          </button>
        ) : PLAYABLE_TYPES.has(c.type) ? (
          <Link
            to={`/student/challenge/${c.id}`}
            className="px-3 py-1.5 text-sm rounded-md bg-brightboost-blue text-white font-semibold hover:bg-brightboost-navy"
          >
            {c.type === "race_track"
              ? t("gallery.ride", { defaultValue: "Ride" })
              : c.type === "sound_duet"
                ? t("gallery.watchListen", {
                    defaultValue: "Watch / Listen",
                  })
                : t("gallery.play")}
          </Link>
        ) : null}
      </div>
    </article>
  );

  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {groups.map((g) =>
        g.items.length === 1 ? (
          renderCard(g.items[0])
        ) : (
          <LikeThisGroup key={g.key} items={g.items} renderCard={renderCard} />
        ),
      )}
    </div>
  );
}
