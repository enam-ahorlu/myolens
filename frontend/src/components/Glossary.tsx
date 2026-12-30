import { GLOSSARY, type GlossaryKey } from "../lib/glossary";

export function Glossary({ only }: { only?: GlossaryKey[] }) {
  return (
    <dl className="glossary">
      {(only ?? (Object.keys(GLOSSARY) as GlossaryKey[])).map((key) => (
        <div key={key}>
          <dt>{GLOSSARY[key].term}</dt>
          <dd>{GLOSSARY[key].meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
