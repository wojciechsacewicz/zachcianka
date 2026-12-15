import { Fragment } from "react";

export function ListName({ name }: { name: string }) {
  const parts = name.split(/(?<=\/)/);
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}
