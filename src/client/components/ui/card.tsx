import type { ComponentChildren, JSX } from "preact";

export function Card(props: { children: ComponentChildren; onClick?: () => void; style?: JSX.CSSProperties }) {
  if (props.onClick) {
    return (
      <button type="button" class="card card-btn" style={props.style} onClick={props.onClick}>
        {props.children}
      </button>
    );
  }
  return <div class="card" style={props.style}>{props.children}</div>;
}
