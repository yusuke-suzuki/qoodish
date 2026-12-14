'use client';

import { AutoLinkPlugin } from '@lexical/react/LexicalAutoLinkPlugin';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { EditorRefPlugin } from '@lexical/react/LexicalEditorRefPlugin';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import type {
  EditorState,
  LexicalEditor,
  SerializedEditorState
} from 'lexical';
import { type RefObject, useEffect } from 'react';
import { validateUrl } from '../../utils/chapterContent.ts';
import ChapterFloatingToolbar from './ChapterFloatingToolbar.tsx';
import ChapterSlashMenu from './ChapterSlashMenu.tsx';
import ChapterToolbar from './ChapterToolbar.tsx';
import { chapterContentStyles, chapterTheme } from './chapterContentTheme.ts';
import {
  chapterAutoLinkMatchers,
  chapterMarkdownTransformers,
  chapterNodes
} from './chapterEditorConfig.ts';
import EmptyBlockPlaceholderPlugin from './EmptyBlockPlaceholderPlugin.tsx';

type Props = {
  initialContent: SerializedEditorState;
  placeholder: string;
  onChange: (content: SerializedEditorState) => void;
  editorRef?: RefObject<LexicalEditor | null>;
  readOnly?: boolean;
};

function ReadOnlyPlugin({ readOnly }: { readOnly: boolean }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  return null;
}

function ChapterContentEditor({
  initialContent,
  placeholder,
  onChange,
  editorRef,
  readOnly = false
}: Props) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const handleChange = (editorState: EditorState) => {
    onChange(editorState.toJSON());
  };

  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'journal',
        nodes: chapterNodes,
        editable: true,
        editorState: JSON.stringify(initialContent),
        theme: chapterTheme,
        onError: (error) => {
          throw error;
        }
      }}
    >
      <Box
        sx={(theme) => ({
          position: 'relative',
          '& .journal-editor-input': {
            outline: 'none',
            minHeight: 120,
            ...theme.typography.body1
          },
          ...chapterContentStyles(theme)
        })}
      >
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              className="journal-editor-input"
              aria-placeholder={placeholder}
              placeholder={() => null}
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <ListPlugin />
        <LinkPlugin validateUrl={validateUrl} />
        <HistoryPlugin />
        <MarkdownShortcutPlugin transformers={chapterMarkdownTransformers} />
        <TabIndentationPlugin />
        <AutoLinkPlugin matchers={chapterAutoLinkMatchers} />
        <EmptyBlockPlaceholderPlugin text={placeholder} />
        {!readOnly && <ChapterSlashMenu />}
        <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
        {editorRef && <EditorRefPlugin editorRef={editorRef} />}
        <ReadOnlyPlugin readOnly={readOnly} />
      </Box>

      {!readOnly &&
        (isMobile ? <ChapterToolbar /> : <ChapterFloatingToolbar />)}
    </LexicalComposer>
  );
}

export default ChapterContentEditor;
