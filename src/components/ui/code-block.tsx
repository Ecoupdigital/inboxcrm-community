import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type CodeLanguage = "json" | "js" | "javascript" | "ts" | "typescript" | "python" | "bash" | "shell" | "html" | "css" | "text";

interface CodeBlockProps {
  code: string;
  language?: CodeLanguage;
  copy?: boolean;
  className?: string;
  maxHeight?: string | number;
}

/**
 * Escape HTML special characters.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Very simple regex-based syntax highlighter.
 * Supports JSON, JS/TS, Python, Bash, HTML/CSS fallbacks.
 * Intentionally lightweight — no deps, no AST.
 */
function highlight(code: string, language: CodeLanguage | undefined): string {
  const lang = (language || "text").toLowerCase() as CodeLanguage;

  if (lang === "text") {
    return escapeHtml(code);
  }

  // Step 1: split into tokens using placeholders to avoid re-matching inside strings/comments
  type Token = { type: "code" | "raw"; value: string };
  const tokens: Token[] = [{ type: "code", value: code }];

  const pushReplace = (regex: RegExp, className: string) => {
    const out: Token[] = [];
    for (const tok of tokens) {
      if (tok.type !== "code") {
        out.push(tok);
        continue;
      }
      let last = 0;
      const src = tok.value;
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(src))) {
        if (m.index > last) {
          out.push({ type: "code", value: src.slice(last, m.index) });
        }
        out.push({
          type: "raw",
          value: `<span class="${className}">${escapeHtml(m[0])}</span>`,
        });
        last = m.index + m[0].length;
        if (m[0].length === 0) regex.lastIndex++;
      }
      if (last < src.length) {
        out.push({ type: "code", value: src.slice(last) });
      }
    }
    tokens.splice(0, tokens.length, ...out);
  };

  // Order matters: comments + strings first (they swallow everything inside)
  if (lang === "js" || lang === "javascript" || lang === "ts" || lang === "typescript") {
    // Block comments
    pushReplace(/\/\*[\s\S]*?\*\//g, "code-comment");
    // Line comments
    pushReplace(/\/\/[^\n]*/g, "code-comment");
    // Strings (single, double, backtick)
    pushReplace(/`(?:\\.|[^`\\])*`/g, "code-string");
    pushReplace(/"(?:\\.|[^"\\])*"/g, "code-string");
    pushReplace(/'(?:\\.|[^'\\])*'/g, "code-string");
    // Numbers
    pushReplace(/\b-?\d+(?:\.\d+)?\b/g, "code-number");
    // Keywords
    pushReplace(
      /\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|async|await|new|class|extends|import|export|from|default|try|catch|finally|throw|typeof|instanceof|in|of|null|undefined|true|false|this|super|void|yield)\b/g,
      "code-keyword",
    );
  } else if (lang === "python") {
    pushReplace(/#[^\n]*/g, "code-comment");
    pushReplace(/"""[\s\S]*?"""/g, "code-string");
    pushReplace(/'''[\s\S]*?'''/g, "code-string");
    pushReplace(/"(?:\\.|[^"\\])*"/g, "code-string");
    pushReplace(/'(?:\\.|[^'\\])*'/g, "code-string");
    pushReplace(/\b-?\d+(?:\.\d+)?\b/g, "code-number");
    pushReplace(
      /\b(?:def|class|if|elif|else|for|while|return|import|from|as|try|except|finally|raise|with|pass|break|continue|lambda|in|not|and|or|is|None|True|False|yield|global|nonlocal|async|await)\b/g,
      "code-keyword",
    );
  } else if (lang === "json") {
    // Strings
    pushReplace(/"(?:\\.|[^"\\])*"(?=\s*:)/g, "code-key");
    pushReplace(/"(?:\\.|[^"\\])*"/g, "code-string");
    pushReplace(/\b-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi, "code-number");
    pushReplace(/\b(?:true|false|null)\b/g, "code-keyword");
  } else if (lang === "bash" || lang === "shell") {
    pushReplace(/#[^\n]*/g, "code-comment");
    pushReplace(/"(?:\\.|[^"\\])*"/g, "code-string");
    pushReplace(/'(?:\\.|[^'\\])*'/g, "code-string");
    pushReplace(/\$[A-Za-z_][A-Za-z0-9_]*/g, "code-variable");
    pushReplace(/\b(?:if|then|else|elif|fi|for|while|do|done|case|esac|in|return|function|export|echo|cd|ls|rm|mv|cp|mkdir|cat|grep|sed|awk|curl|wget)\b/g, "code-keyword");
    pushReplace(/\b-?\d+\b/g, "code-number");
  } else {
    // Fallback: just escape
    return escapeHtml(code);
  }

  return tokens
    .map((t) => (t.type === "raw" ? t.value : escapeHtml(t.value)))
    .join("");
}

export function CodeBlock({
  code,
  language = "text",
  copy = true,
  className,
  maxHeight,
}: CodeBlockProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      console.error("failed to copy code", err);
    }
  }, [code]);

  const html = React.useMemo(() => highlight(code, language), [code, language]);

  return (
    <div
      className={cn(
        "card-terminal relative group overflow-hidden",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border/60 bg-muted/30">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
          {language}
        </span>
        {copy && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] font-mono text-muted-foreground hover:text-foreground hover:bg-background/60"
            onClick={handleCopy}
            aria-label={copied ? "copiado" : "copiar codigo"}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 mr-1 text-success" />
                copiado
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 mr-1" />
                copiar
              </>
            )}
          </Button>
        )}
      </div>

      {/* Code */}
      <pre
        className="font-mono text-[12px] leading-relaxed p-3 text-foreground whitespace-pre-wrap break-words"
        style={maxHeight ? { maxHeight, overflowY: "auto", overflowX: "hidden" } : { overflowX: "hidden" }}
      >
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}
