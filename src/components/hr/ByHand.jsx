// The one mark for a record that was entered or changed by hand (only the super admin can do
// that): an orange pencil. Every place that shows such a record uses one of these, so the mark
// looks the same on a badge, in a grid cell, in a list and in a legend.
//   <ByHandBadge hand={dayByHand(day)} />            pill "By hand" — the tooltip says who, when and why
//   <ByHandBadge hand={…} showBy />                  pill "By hand · Super admin"
//   <ByHandMark hand={…} />                          just the pencil, for tight spots (a name in a list, a table cell)
//   <ByHandLine hand={…} />                          the full line: "Entered by hand by … · … · “…”"
//   <ByHandLegend />                                 the legend entry for grids
// `hand` is what lib/hr.js's dayByHand / sessionByHand / partnerDayByHand return; null renders nothing.
import { RiPencilFill } from '@remixicon/react';
import Badge from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { byHandText } from '../../lib/hr';
import '../../pages/HR.css';

export function ByHandBadge({ hand, showBy = false, children }) {
  if (!hand) return null;
  const text = byHandText(hand);
  return (
    <Tooltip content={text} delay={150}>
      <Badge color="orange" icon={RiPencilFill} className="by-hand" tabIndex={0} aria-label={text}>
        {children || (showBy && hand.by ? `By hand · ${hand.by}` : 'By hand')}
      </Badge>
    </Tooltip>
  );
}

// `plain`: inside a button or a link, where a second focus stop is not allowed — the text is the title.
export function ByHandMark({ hand, label, plain = false }) {
  if (!hand) return null;
  const text = label || byHandText(hand);
  if (plain) return <span className="by-hand-mark" role="img" aria-label={text} title={text}><RiPencilFill size={11} aria-hidden="true" /></span>;
  return (
    <Tooltip content={text} delay={150}>
      <span className="by-hand-mark" role="img" aria-label={text} tabIndex={0}><RiPencilFill size={11} aria-hidden="true" /></span>
    </Tooltip>
  );
}

export function ByHandLine({ hand }) {
  if (!hand) return null;
  return (
    <div className="by-hand-line" role="status">
      <RiPencilFill size={16} aria-hidden="true" />
      <span>{byHandText(hand)}</span>
    </div>
  );
}

// `cell`: in a grid of small day squares the mark is the orange corner dot, so the legend shows that.
export function ByHandLegend({ what = 'Entered or changed by hand', cell = false }) {
  return (
    <span className="by-hand-legend">
      {cell ? <span className="hr-swatch hr-s-present is-corrected" aria-hidden="true">P</span>
        : <span className="by-hand-mark" aria-hidden="true"><RiPencilFill size={11} /></span>}
      {what}
    </span>
  );
}
