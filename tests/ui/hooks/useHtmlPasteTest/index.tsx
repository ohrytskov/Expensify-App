import {act, renderHook} from '@testing-library/react-native';
import type {RefObject} from 'react';
import type {TextInput} from 'react-native';
import useHtmlPaste from '@hooks/useHtmlPaste';
import waitForBatchedUpdatesWithAct from '../../../utils/waitForBatchedUpdatesWithAct';

type UseHtmlPasteReturn = {
    handlePastePlainText?: (event: ClipboardEvent) => void;
};

jest.mock('@src/hooks/useHtmlPaste', (): typeof useHtmlPaste => {
    return jest.requireActual('@hooks/useHtmlPaste/index.ts');
});

describe('useHtmlPaste - handlePastePlainText', () => {
    let textInputRef: RefObject<(HTMLDivElement & Partial<TextInput>) | null>;

    const createMockClipboardEvent = (text: string, otherClipboardData: Record<string, string> = {}): ClipboardEvent => {
        const clipboardTextByType: Record<string, string> = {
            'text/plain': text,
            ...otherClipboardData,
        };

        const clipboardData = {
            getData: (type: string) => clipboardTextByType[type] ?? '',
            files: [] as unknown as FileList,
            items: [] as unknown as DataTransferItemList,
            types: Object.keys(clipboardTextByType),
        };
        return {
            clipboardData,
            preventDefault: jest.fn(),
        } as unknown as ClipboardEvent;
    };

    const mockWindowSelection = (selectedText: string) => {
        const range = document.createRange();
        range.selectNodeContents(textInputRef.current as Node);
        range.deleteContents();
        const textNode = document.createTextNode(selectedText);
        range.insertNode(textNode);

        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
    };

    beforeEach(() => {
        jest.clearAllMocks();

        const div = document.createElement('div');
        div.setAttribute('contenteditable', 'true');
        div.textContent = '';
        document.body.appendChild(div);
        textInputRef = {current: div} as RefObject<HTMLDivElement & Partial<TextInput>>;

        if (!Range.prototype.getBoundingClientRect) {
            Range.prototype.getBoundingClientRect = () =>
                ({
                    top: 0,
                    left: 0,
                    width: 0,
                    height: 0,
                    right: 0,
                    bottom: 0,
                    x: 0,
                    y: 0,
                    toJSON: () => {},
                }) as DOMRect;
        }
    });

    afterEach(() => {
        document.body.removeChild(textInputRef.current as Node);
    });

    it('Paste URL with selection → produces Markdown link', async () => {
        const selectedText = 'Expensify';
        const url = 'https://expensify.com';
        const markdownLink = `[${selectedText}](${url})`;

        mockWindowSelection(selectedText);
        const event = createMockClipboardEvent(url);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result?.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe(markdownLink);
        }
    });

    it('Paste URL without selection → raw URL', async () => {
        const url = 'https://example.com';
        mockWindowSelection('');
        const event = createMockClipboardEvent(url);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe(url);
        }
    });

    it('Paste non-URL text → raw paste', async () => {
        const plainText = 'Hello World';
        mockWindowSelection('what up');
        const event = createMockClipboardEvent(plainText);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe(plainText);
        }
    });

    it('should not trim trailing whitespace when pasting', async () => {
        const textWithTrailingWhitespace = 'Hello World   ';
        mockWindowSelection('');
        const event = createMockClipboardEvent(textWithTrailingWhitespace);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe(textWithTrailingWhitespace);
            expect(textInputRef.current?.textContent?.endsWith('   ')).toBe(true);
        }
    });

    it('Paste Quill Delta JSON (bold) → converts to Markdown', async () => {
        const quillDeltaJSON = JSON.stringify({
            ops: [{insert: 'Test '}, {attributes: {bold: true}, insert: 'bold'}, {insert: ' text'}],
        });

        mockWindowSelection('');
        const event = createMockClipboardEvent(quillDeltaJSON);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe('Test *bold* text');
        }
    });

    it('Paste Quill Delta JSON (no formatting) → pastes plain text', async () => {
        const quillDeltaJSON = JSON.stringify({
            ops: [{insert: 'Hello'}],
        });

        mockWindowSelection('');
        const event = createMockClipboardEvent(quillDeltaJSON);

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe('Hello');
        }
    });

    it('Prefer text/markdown over text/plain when available', async () => {
        const event = createMockClipboardEvent('plain', {
            'text/markdown': '*markdown*',
        });

        mockWindowSelection('');

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe('*markdown*');
        }
    });

    it('Prefer slack/texty over text/plain when available', async () => {
        const event = createMockClipboardEvent('plain', {
            'slack/texty': '*from slack*',
        });

        mockWindowSelection('');

        const {result} = renderHook<UseHtmlPasteReturn | void, void>(() => useHtmlPaste(textInputRef as unknown as RefObject<TextInput | (HTMLTextAreaElement & TextInput)>));
        await waitForBatchedUpdatesWithAct();

        expect(result?.current).toBeDefined();

        if (result?.current) {
            const handlePastePlainText = result.current.handlePastePlainText;

            act(() => handlePastePlainText?.(event));

            expect(textInputRef.current?.textContent).toBe('*from slack*');
        }
    });
});
