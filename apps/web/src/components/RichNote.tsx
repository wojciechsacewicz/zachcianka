import {
  createLibrary,
  defineComponent,
  Renderer,
} from "@openuidev/react-lang";
import { createContext, type ReactNode, useContext, useState } from "react";
import { z } from "zod/v4";

import type { Language } from "@/lib/i18n";

const LanguageContext = createContext<Language>("pl");

const secureUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.port;
});
const optionalUrl = z.union([z.literal(""), secureUrl]);

const NoteLead = defineComponent({
  name: "NoteLead",
  description: "Introduction and preparation details for a note or recipe.",
  props: z.object({ text: z.string(), meta: z.string() }),
  component: ({ props }) => (
    <header className="rich-note-lead">
      <p>{props.text}</p>
      {props.meta && <small>{props.meta}</small>}
    </header>
  ),
});

function ExternalImage({ url, alt }: { url: string; alt: string }) {
  const language = useContext(LanguageContext);
  const [shown, setShown] = useState(false);
  if (shown)
    return <img src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" />;
  const host = new URL(url).hostname;
  return (
    <button
      type="button"
      className="rich-note-image-gate"
      onClick={(event) => {
        event.preventDefault();
        setShown(true);
      }}
    >
      <span>{alt}</span>
      <small>
        {language === "pl" ? "Pokaż zdjęcie z " : "Show image from "}
        <bdi>{host}</bdi>
      </small>
    </button>
  );
}

const NoteImage = defineComponent({
  name: "NoteImage",
  description:
    "Full-width editorial photo with an alt description, caption and attribution link.",
  props: z.object({
    url: secureUrl,
    alt: z.string(),
    caption: z.string(),
    sourceUrl: optionalUrl,
  }),
  component: ({ props }) => {
    const language = useContext(LanguageContext);
    return (
      <figure className="rich-note-image">
        <ExternalImage url={props.url} alt={props.alt} />
        {(props.caption || props.sourceUrl) && (
          <figcaption>
            {props.caption}
            {props.sourceUrl && (
              <a
                aria-label={
                  language === "pl" ? "Źródło zdjęcia" : "Image source"
                }
                href={props.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                ↗
              </a>
            )}
          </figcaption>
        )}
      </figure>
    );
  },
});

const NoteHeading = defineComponent({
  name: "NoteHeading",
  description: "Heading separating note sections.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <h3 className="rich-note-heading">{props.text}</h3>,
});

const NoteParagraph = defineComponent({
  name: "NoteParagraph",
  description: "Short body paragraph.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="rich-note-paragraph">{props.text}</p>,
});

const NoteIngredients = defineComponent({
  name: "NoteIngredients",
  description: "Interactive ingredient checklist for recipes.",
  props: z.object({ items: z.array(z.string()), title: z.string() }),
  component: ({ props }) => {
    const [done, setDone] = useState<number[]>([]);
    const language = useContext(LanguageContext);
    return (
      <section className="rich-note-ingredients">
        <h3>
          {props.title || (language === "pl" ? "Składniki" : "Ingredients")}
        </h3>
        <ul>
          {props.items.map((item, index) => (
            <li key={index}>
              <label>
                <input
                  type="checkbox"
                  checked={done.includes(index)}
                  onChange={(event) =>
                    setDone((previous) =>
                      event.target.checked
                        ? [...previous, index]
                        : previous.filter((i) => i !== index),
                    )
                  }
                />
                <span>{item}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
    );
  },
});

const NoteSteps = defineComponent({
  name: "NoteSteps",
  description: "Ordered cooking or how-to instructions.",
  props: z.object({ items: z.array(z.string()), title: z.string() }),
  component: ({ props }) => {
    const language = useContext(LanguageContext);
    return (
      <section className="rich-note-steps">
        <h3>
          {props.title || (language === "pl" ? "Przygotowanie" : "Steps")}
        </h3>
        <ol>
          {props.items.map((item, index) => (
            <li key={index}>
              <span className="rich-note-step-number" aria-hidden="true">
                {index + 1}
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </section>
    );
  },
});

const NoteTip = defineComponent({
  name: "NoteTip",
  description: "Helpful preparation tip or caution.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => (
    <aside className="rich-note-tip">
      <span aria-hidden="true">✳</span>
      <p>{props.text}</p>
    </aside>
  ),
});

const NoteCard = defineComponent({
  name: "NoteCard",
  description: "Compact info card with an optional safe external link.",
  props: z.object({ title: z.string(), text: z.string(), url: optionalUrl }),
  component: ({ props }) => (
    <section className="rich-note-card">
      <strong>{props.title}</strong>
      <p>{props.text}</p>
      {props.url && (
        <a
          href={props.url}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {props.url.replace(/^https:\/\//, "")}
        </a>
      )}
    </section>
  ),
});

const NoteGallery = defineComponent({
  name: "NoteGallery",
  description: "Responsive gallery with up to six captioned pictures.",
  props: z.object({
    images: z.array(
      z.object({
        url: secureUrl,
        alt: z.string(),
        caption: z.string().optional(),
      }),
    ),
  }),
  component: ({ props }) => (
    <div className="rich-note-gallery">
      {props.images.map((photo, index) => (
        <figure key={index}>
          <a
            href={photo.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            <ExternalImage url={photo.url} alt={photo.alt} />
          </a>
          {photo.caption && <figcaption>{photo.caption}</figcaption>}
        </figure>
      ))}
    </div>
  ),
});

const NoteChecklist = defineComponent({
  name: "NoteChecklist",
  description:
    "Interactive local checklist for tasks, selection or purchase criteria.",
  props: z.object({ items: z.array(z.string()), title: z.string() }),
  component: ({ props }) => {
    const [done, setDone] = useState<number[]>([]);
    const language = useContext(LanguageContext);
    return (
      <section className="rich-note-ingredients rich-note-checklist">
        <h3>
          {props.title || (language === "pl" ? "Lista kontrolna" : "Checklist")}
        </h3>
        <ul>
          {props.items.map((item, index) => (
            <li key={index}>
              <label>
                <input
                  type="checkbox"
                  checked={done.includes(index)}
                  onChange={(event) =>
                    setDone((previous) =>
                      event.target.checked
                        ? [...previous, index]
                        : previous.filter((i) => i !== index),
                    )
                  }
                />
                <span>{item}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
    );
  },
});

const NoteTable = defineComponent({
  name: "NoteTable",
  description: "Mobile-scrollable comparison table.",
  props: z.object({
    headers: z.array(z.string()),
    rows: z.array(z.array(z.string())),
    title: z.string(),
  }),
  component: ({ props }) => {
    const language = useContext(LanguageContext);
    return (
      <section className="rich-note-table-section">
        {props.title && <h3>{props.title}</h3>}
        <div
          className="rich-note-table-scroll"
          role="region"
          aria-label={
            props.title ||
            (language === "pl" ? "Tabela porównawcza" : "Comparison table")
          }
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                {props.headers.map((header, index) => (
                  <th scope="col" key={index}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  },
});

const NotePage = defineComponent({
  name: "NotePage",
  description: "Root layout for an illustrated shared note.",
  props: z.object({
    blocks: z.array(
      z.union([
        NoteLead.ref,
        NoteImage.ref,
        NoteHeading.ref,
        NoteParagraph.ref,
        NoteIngredients.ref,
        NoteSteps.ref,
        NoteTip.ref,
        NoteCard.ref,
        NoteGallery.ref,
        NoteChecklist.ref,
        NoteTable.ref,
      ]),
    ),
  }),
  component: ({ props, renderNode }) => (
    <article className="rich-note-page">{renderNode(props.blocks)}</article>
  ),
});

/** Own closed component library: stored notes cannot invoke remote tools or render arbitrary HTML. */
export const richNoteLibrary = createLibrary({
  root: "NotePage",
  components: [
    NotePage,
    NoteLead,
    NoteImage,
    NoteHeading,
    NoteParagraph,
    NoteIngredients,
    NoteSteps,
    NoteTip,
    NoteCard,
    NoteGallery,
    NoteChecklist,
    NoteTable,
  ],
});

export function RichNote({
  source,
  language,
  fallback,
}: {
  source: string;
  language: Language;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <LanguageContext.Provider value={language}>
      <Renderer
        response={source}
        library={richNoteLibrary}
        isStreaming={false}
        toolProvider={null}
        onError={(errors) => {
          if (errors.some((error) => error.severity !== "warning"))
            setFailed(true);
        }}
      />
    </LanguageContext.Provider>
  );
}
