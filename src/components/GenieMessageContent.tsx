"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShoppingBag, Square } from "lucide-react";
import { DeliveryFeeRows } from "./FoodDesign";
import { parseGenieReply } from "@/lib/format-genie-message";
import type { ToolTraceEvent } from "@/lib/types";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  return text.split(/(\\[*_`\\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((part, index) => {
    if (/^\\[*_`\\]$/.test(part)) return part.slice(1);
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function splitQuantityItem(item: string): { qty?: string; name: string } {
  const match = item.match(/^(\d+\s*[×x])\s+(.+)$/);
  if (!match) return { name: item };
  return { qty: match[1].replace("x", "×"), name: match[2] };
}

export default function GenieMessageContent({
  content,
  traces,
  provider,
  canQuickConfirm,
  streaming,
  isSpeaking,
  onQuickConfirm,
  onOpenOrders,
  onStopSpeaking,
}: {
  content: string;
  traces?: ToolTraceEvent[];
  provider?: string;
  canQuickConfirm?: boolean;
  streaming?: boolean;
  isSpeaking?: boolean;
  onQuickConfirm?: () => void;
  onOpenOrders?: () => void;
  onStopSpeaking?: () => void;
}) {
  const parsed = content ? parseGenieReply(content) : null;
  const totalTraceMs = traces?.reduce((sum, trace) => sum + trace.duration_ms, 0) ?? 0;
  const allTracesOk = traces ? traces.every((trace) => trace.ok) : true;

  return (
    <div className="chat-message">
      {!parsed ? (
        <p className="genie-thinking">Genie is looking…</p>
      ) : parsed.kind === "cart_preview" ? (
        <div className="genie-reply-card genie-preview-card">
          <div className="genie-card-head">
            <div>
              <span className="genie-card-eyebrow">
                <ShoppingBag size={12} /> Order preview
              </span>
              <h3>{parsed.restaurant}</h3>
            </div>
            <span className="genie-eta-pill">
              <Clock size={12} /> {parsed.etaMinutes} min
            </span>
          </div>

          <ul className="genie-item-list">
            {parsed.items.map((item, idx) => {
              const { qty, name } = splitQuantityItem(item);
              return (
                <li key={idx}>
                  {qty && <span className="genie-qty-badge">{qty}</span>}
                  <span>{name}</span>
                </li>
              );
            })}
          </ul>

          <dl className="genie-bill-rows">
            <div>
              <dt>Items</dt>
              <dd>{parsed.subtotal}</dd>
            </div>
            <DeliveryFeeRows
              subtotal={Number(parsed.subtotal.replace(/[^\d]/g, ""))}
              deliveryFee={Number(parsed.deliveryFee.replace(/[^\d]/g, ""))}
              label="Delivery"
            />
            <div>
              <dt>Taxes</dt>
              <dd>{parsed.taxes}</dd>
            </div>
            <div className="genie-bill-total">
              <dt>Total</dt>
              <dd>{parsed.total}</dd>
            </div>
          </dl>

          <p className="genie-address-line">
            <MapPin size={13} />
            <span>{parsed.address}</span>
          </p>

          {parsed.warnings.length > 0 && (
            <div className="genie-warning-box" role="note">
              <AlertTriangle size={14} />
              <span>{parsed.warnings.join(" ")}</span>
            </div>
          )}

          <div className="genie-card-actions">
            <small>Reply “yes” to confirm{parsed.needsSecondConfirm ? " (over ₹2,000)" : ""}</small>
            {canQuickConfirm && onQuickConfirm && (
              <button
                type="button"
                className="button primary genie-confirm-btn"
                disabled={streaming}
                onClick={onQuickConfirm}
              >
                Confirm &amp; place
              </button>
            )}
          </div>
        </div>
      ) : parsed.kind === "order_placed" ? (
        <div className="genie-reply-card genie-confirmed-card">
          <div className="genie-card-head">
            <div>
              <span className="genie-card-eyebrow is-confirmed">
                <CheckCircle2 size={12} /> Order placed
              </span>
              <h3>{parsed.restaurant}</h3>
            </div>
            <span className="genie-eta-pill">
              <Clock size={12} /> {parsed.etaMinutes} min
            </span>
          </div>

          <div className="genie-order-meta">
            <div>
              <span>Order ID</span>
              <code>{parsed.orderId}</code>
            </div>
            <div>
              <span>Total paid</span>
              <b>{parsed.total}</b>
            </div>
          </div>

          {onOpenOrders && (
            <div className="genie-card-actions">
              <small>Live tracking started</small>
              <button type="button" className="button secondary genie-confirm-btn" onClick={onOpenOrders}>
                Track order
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="genie-structured-body space-y-2">
          {parsed.blocks.map((block, index) => {
            if (block.type === "heading") return <h3 className="genie-response-heading" key={index}>{renderInlineMarkdown(block.text)}</h3>;
            if (block.type === "table") {
              return (
                <div className="genie-table-region" role="region" aria-label="Genie results table" tabIndex={0} key={index}>
                  <table className="genie-table">
                    <thead><tr>{block.headers.map((header, column) => (
                      <th key={column} scope="col" data-align={block.alignments[column]}>{renderInlineMarkdown(header)}</th>
                    ))}</tr></thead>
                    <tbody>{block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>{row.map((cell, column) => (
                        <td key={column} data-align={block.alignments[column]}
                          className={/^(?:₹\s*[\d,.]+|\d+\s*(?:min|minutes?))$/i.test(cell.replaceAll("**", "")) ? "genie-table-value" : undefined}>
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}</tr>
                    ))}</tbody>
                  </table>
                </div>
              );
            }
            if (block.type === "ordered_list") {
              return (
                <ol key={index} className="genie-list list-decimal pl-4 space-y-1">
                  {block.items.map((item, itemIdx) => (
                    <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
                  ))}
                </ol>
              );
            }
            if (block.type === "bullet_list") {
              return (
                <ul key={index} className="genie-list list-disc pl-4 space-y-1">
                  {block.items.map((item, itemIdx) => (
                    <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
                  ))}
                </ul>
              );
            }
            return <p key={index}>{renderInlineMarkdown(block.text)}</p>;
          })}
        </div>
      )}

      {isSpeaking && onStopSpeaking && (
        <div className="genie-speaking-bar">
          <button type="button" className="genie-stop-speaking-btn" aria-label="Stop speaking" onClick={onStopSpeaking}>
            <Square size={11} fill="currentColor" />
            <span>Stop speaking</span>
          </button>
        </div>
      )}

      {provider === "deterministic-fallback" && <small className="chat-mode">Limited mode</small>}
      {provider === "cart-info" && <small className="chat-mode">From your cart</small>}

      {!!traces?.length && (
        <details className="tool-steps-group">
          <summary>
            {allTracesOk ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
            <span>
              {traces.length} {traces.length === 1 ? "step" : "steps"} completed
            </span>
            <small>{totalTraceMs} ms</small>
          </summary>
          <div className="tool-traces">
            {traces.map((trace) => (
              <details key={trace.id}>
                <summary>
                  {trace.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                  <span>{trace.tool.replaceAll("_", " ")}</span>
                  <small>{trace.duration_ms} ms</small>
                </summary>
                <pre>{JSON.stringify({ args: trace.args, result: trace.result }, null, 2)}</pre>
              </details>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
