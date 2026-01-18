import {useCallback, useEffect, useRef} from 'react';
import {isStandaloneURL, toMarkdownLink} from '@libs/MarkdownLinkHelpers';
import Parser from '@libs/Parser';
import CONST from '@src/CONST';
import type UseHtmlPaste from './types';

type QuillDeltaOp = {
    insert: string;
    attributes?: {
        bold?: boolean;
        italic?: boolean;
        strike?: boolean;
        code?: boolean;
        link?: string;
    };
};

type QuillDelta = {
    ops: QuillDeltaOp[];
};

const escapeHTML = (text: string) =>
    text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');

const escapeAttribute = (text: string) => escapeHTML(text).replaceAll('\n', '');

const getMarkdownFromQuillDelta = (clipboardText: string): string | null => {
    if (!clipboardText) {
        return null;
    }

    const trimmedClipboardText = clipboardText.trim();
    if (!/^\{\s*"ops"\s*:\s*\[/.test(trimmedClipboardText)) {
        return null;
    }

    let parsedDelta: unknown;
    try {
        parsedDelta = JSON.parse(trimmedClipboardText);
        // eslint-disable-next-line no-empty
    } catch (e) {}

    if (!parsedDelta || typeof parsedDelta !== 'object' || !('ops' in parsedDelta)) {
        return null;
    }

    const parsedDeltaObject = parsedDelta as Record<string, unknown>;
    const parsedDeltaKeys = Object.keys(parsedDeltaObject);
    if (parsedDeltaKeys.length !== 1 || parsedDeltaKeys[0] !== 'ops') {
        return null;
    }

    const {ops} = parsedDeltaObject as {ops?: unknown};

    if (!Array.isArray(ops)) {
        return null;
    }

    const quillOps: QuillDelta['ops'] = [];
    for (const op of ops) {
        if (!op || typeof op !== 'object' || !('insert' in op)) {
            return null;
        }

        const insert = (op as {insert?: unknown}).insert;
        if (typeof insert !== 'string') {
            return null;
        }

        const rawAttributes = (op as {attributes?: unknown}).attributes;
        let attributes: QuillDeltaOp['attributes'];
        if (rawAttributes === undefined) {
            attributes = undefined;
        } else if (rawAttributes && typeof rawAttributes === 'object' && !Array.isArray(rawAttributes)) {
            const attributesObject = rawAttributes as Record<string, unknown>;
            const normalizedAttributes: QuillDeltaOp['attributes'] = {};
            if (typeof attributesObject.bold === 'boolean') {
                normalizedAttributes.bold = attributesObject.bold;
            }
            if (typeof attributesObject.italic === 'boolean') {
                normalizedAttributes.italic = attributesObject.italic;
            }
            if (typeof attributesObject.strike === 'boolean') {
                normalizedAttributes.strike = attributesObject.strike;
            }
            if (typeof attributesObject.code === 'boolean') {
                normalizedAttributes.code = attributesObject.code;
            }
            if (typeof attributesObject.link === 'string') {
                normalizedAttributes.link = attributesObject.link;
            }
            attributes = Object.keys(normalizedAttributes).length > 0 ? normalizedAttributes : undefined;
        } else {
            return null;
        }

        quillOps.push({insert, attributes});
    }

    let html = '';
    for (const op of quillOps) {
        let htmlText = escapeHTML(op.insert).replaceAll('\n', '<br>');
        const attributes = op.attributes;

        if (attributes?.code) {
            htmlText = `<code>${htmlText}</code>`;
        }
        if (attributes?.bold) {
            htmlText = `<strong>${htmlText}</strong>`;
        }
        if (attributes?.italic) {
            htmlText = `<em>${htmlText}</em>`;
        }
        if (attributes?.strike) {
            htmlText = `<del>${htmlText}</del>`;
        }
        if (attributes?.link) {
            htmlText = `<a href="${escapeAttribute(attributes.link)}">${htmlText}</a>`;
        }

        html += htmlText;
    }

    return Parser.htmlToMarkdown(html, {});
};

const insertAtCaret = (target: HTMLElement, insertedText: string, maxLength: number) => {
    const currentText = target.textContent ?? '';

    let availableLength = maxLength - currentText.length;
    if (availableLength <= 0) {
        return;
    }

    let text = insertedText;

    const selection = window.getSelection();
    if (selection?.rangeCount) {
        const range = selection.getRangeAt(0);
        const selectedText = range.toString();
        availableLength -= selectedText.length;
        if (availableLength <= 0) {
            return;
        }
        text = text.slice(0, availableLength);
        range.deleteContents();

        const node = document.createTextNode(text);
        range.insertNode(node);

        // Move caret to the end of the newly inserted text node.
        range.setStart(node, node.length);
        range.setEnd(node, node.length);
        selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);

        // Dispatch input event to trigger Markdown Input to parse the new text
        target.dispatchEvent(new Event('input', {bubbles: true}));
    }
};

const useHtmlPaste: UseHtmlPaste = (textInputRef, preHtmlPasteCallback, isActive = false, maxLength = CONST.MAX_COMMENT_LENGTH + 1) => {
    /**
     * Set pasted text to clipboard
     * @param {String} text
     */
    const paste = useCallback(
        (text: string) => {
            try {
                const textInputHTMLElement = textInputRef.current as HTMLElement;
                if (textInputHTMLElement?.hasAttribute('contenteditable')) {
                    insertAtCaret(textInputHTMLElement, text, maxLength);
                } else {
                    const htmlInput = textInputRef.current as unknown as HTMLInputElement;
                    const availableLength = maxLength - (htmlInput.value?.length ?? 0);
                    htmlInput.setRangeText(text.slice(0, availableLength));
                }

                requestAnimationFrame(() => {
                    const selection = window.getSelection();
                    if (selection && selection.rangeCount > 0) {
                        const range = selection.getRangeAt(0);
                        const caretRect = range.getBoundingClientRect();
                        const inputRect = textInputHTMLElement.getBoundingClientRect();

                        // Calculate position need to scroll to
                        const scrollLeft = Math.max(0, caretRect.left - inputRect.left + textInputHTMLElement.scrollLeft - textInputHTMLElement.clientWidth / 2);
                        const scrollTop = Math.max(0, caretRect.top - inputRect.top + textInputHTMLElement.scrollTop - textInputHTMLElement.clientHeight / 2);

                        // Auto scroll to the position of cursor
                        textInputHTMLElement.scrollLeft = scrollLeft;
                        textInputHTMLElement.scrollTop = scrollTop;
                    }
                });

                // Pointer will go out of sight when a large paragraph is pasted on the web. Refocusing the input keeps the cursor in view.
                // To avoid the keyboard toggle issue in mWeb if using blur() and focus() functions, we just need to dispatch the event to trigger the onFocus handler
                // We need to trigger the bubbled "focusin" event to make sure the onFocus handler is triggered
                textInputHTMLElement.dispatchEvent(
                    new FocusEvent('focusin', {
                        bubbles: true,
                    }),
                );
                // eslint-disable-next-line no-empty
            } catch (e) {}
            // We only need to set the callback once.
            // eslint-disable-next-line react-hooks/exhaustive-deps
        },
        [maxLength, textInputRef],
    );

    /**
     * Manually place the pasted HTML into Composer
     *
     * @param {String} html - pasted HTML
     */
    const handlePastedHTML = useCallback(
        (html: string) => {
            paste(Parser.htmlToMarkdown(html, {}));
        },
        [paste],
    );

    /**
     * Paste the plaintext content into Composer.
     * If the clipboard contains a single URL and there is selected text, wrap the selected text in a markdown link.
     */
    const handlePastePlainText = useCallback(
        (event: ClipboardEvent) => {
            const clipboardData = event.clipboardData;
            if (!clipboardData) {
                return;
            }

            // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
            const clipboardPlainText = clipboardData.getData('text/plain') || clipboardData.getData('text/uri-list');

            const selection = window.getSelection?.();
            const selectedText = selection?.toString() ?? '';

            if (clipboardPlainText && isStandaloneURL(clipboardPlainText) && selectedText) {
                paste(toMarkdownLink(selectedText, clipboardPlainText));
                return;
            }

            // Prefer markdown-like clipboard types over plain text when no HTML is available.
            const clipboardMarkdownText = clipboardData.getData('text/markdown');
            const clipboardSlackTexty = clipboardData.getData('slack/texty');
            const clipboardQuillDeltaText = clipboardPlainText ? getMarkdownFromQuillDelta(clipboardPlainText) : null;

            const clipboardText = clipboardMarkdownText || clipboardSlackTexty || clipboardQuillDeltaText || clipboardPlainText;
            if (!clipboardText) {
                return;
            }

            paste(clipboardText);
        },
        [paste],
    );

    const handlePaste = useCallback(
        (event: ClipboardEvent) => {
            if (!textInputRef.current) {
                return;
            }

            if (preHtmlPasteCallback?.(event)) {
                return;
            }

            const isFocused = textInputRef.current?.isFocused();

            if (!isFocused) {
                return;
            }

            event.preventDefault();

            const TEXT_HTML = 'text/html';

            // If paste contains HTML
            if (event.clipboardData?.types?.includes(TEXT_HTML)) {
                const pastedHTML = event.clipboardData.getData(TEXT_HTML);

                const domparser = new DOMParser();
                const parsedDocument = domparser.parseFromString(pastedHTML, TEXT_HTML);
                const embeddedImages = parsedDocument.images;

                // Exclude parsing img tags in the HTML, as fetching the image via fetch triggers a connect-src Content-Security-Policy error.
                if (embeddedImages.length > 0 && embeddedImages[0].src) {
                    // If HTML has emoji, then treat this as plain text.
                    if (embeddedImages[0].dataset && embeddedImages[0].dataset.stringifyType === 'emoji') {
                        handlePastePlainText(event);
                        return;
                    }
                }
                // If HTML starts with <p dir="ltr">, it might have been copied from the markdown input from the native app and
                // saved to clipboard with additional styling. Treat it as plain text only if it doesn't contain markdown-like HTML.
                const hasMarkdownLikeHTML = !!parsedDocument.querySelector('a,b,strong,i,em,s,del,code,pre,blockquote,ul,ol,li');
                if (pastedHTML.startsWith('<p dir="ltr">') && !hasMarkdownLikeHTML) {
                    handlePastePlainText(event);
                    return;
                }
                handlePastedHTML(pastedHTML);
                return;
            }
            handlePastePlainText(event);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [handlePastedHTML, handlePastePlainText, preHtmlPasteCallback],
    );

    const handlePasteRef = useRef<(event: ClipboardEvent) => void>(handlePaste);
    useEffect(() => {
        handlePasteRef.current = handlePaste;
    }, [handlePaste]);

    useEffect(() => {
        if (!isActive) {
            return;
        }

        const listener = (event: ClipboardEvent) => {
            handlePasteRef.current(event);
        };

        document.addEventListener('paste', listener, true);

        return () => {
            document.removeEventListener('paste', listener, true);
        };
    }, [isActive]);

    return {
        handlePastePlainText,
    };
};

export default useHtmlPaste;
