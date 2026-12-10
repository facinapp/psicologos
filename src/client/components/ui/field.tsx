import type { ComponentChildren } from "preact";

export function Field(props: { label: string; htmlFor?: string; children: ComponentChildren }) {
  return (
    <div style={{ marginTop: 12 }}>
      <label class="label" htmlFor={props.htmlFor}>{props.label}</label>
      {props.children}
    </div>
  );
}
