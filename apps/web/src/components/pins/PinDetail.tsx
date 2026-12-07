'use client';

import { KeyboardArrowLeft } from '@mui/icons-material';
import { Box, Button, Card, CardContent, Typography } from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import type {
  AppMap,
  ContentRef,
  Pin,
  PinProperty
} from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import CommentList from '../common/CommentList.tsx';
import ContentCardHeader from '../common/ContentCardHeader.tsx';
import Link from '../common/Link.tsx';
import PhotoGrid from '../common/PhotoGrid.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import DeletePinDialog from './DeletePinDialog.tsx';
import EditPinDialog from './EditPinDialog.tsx';
import PinCardActions from './PinCardActions.tsx';
import PinMenuButton from './PinMenuButton.tsx';
import PinTags from './PinTags.tsx';

type Props = {
  pin: Pin;
  map: AppMap | null;
  pinProperties: PinProperty[];
};

export default function PinDetail({ pin, map, pinProperties }: Props) {
  const dictionary = useDictionary();

  const { lang } = useParams<{ lang: string }>();
  const router = useRouter();

  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const subject: ContentRef = { type: 'pin', id: pin.id };

  return (
    <>
      <Card>
        <ContentCardHeader
          author={pin.author}
          map={pin.map}
          createdAt={pin.created_at}
          action={
            <ProfileBoundary>
              {(profile) => (
                <PinMenuButton
                  pin={pin}
                  currentProfile={profile}
                  onReportClick={() => setReportDialogOpen(true)}
                  onEditClick={() => setEditDialogOpen(true)}
                  onDeleteClick={() => setDeleteDialogOpen(true)}
                  hideDetail
                />
              )}
            </ProfileBoundary>
          }
        />
        <CardContent sx={{ py: 0 }}>
          <Typography variant="h5" component="h2" gutterBottom>
            {pin.name}
          </Typography>

          <Typography
            component="p"
            gutterBottom
            sx={{ whiteSpace: 'pre-wrap' }}
          >
            {pin.comment}
          </Typography>

          <PinTags
            key={pin.id}
            pin={pin}
            map={map}
            pinProperties={pinProperties}
            onSaved={router.refresh}
          />

          {pin.images.length > 0 && (
            <PhotoGrid images={pin.images} title={pin.name} />
          )}
        </CardContent>
        <PinCardActions pin={pin} onCommentAdded={router.refresh} />

        {pin.comments.length > 0 && (
          <CardContent>
            <CommentList
              subject={subject}
              comments={pin.comments}
              onDeleted={router.refresh}
              onLiked={router.refresh}
            />
          </CardContent>
        )}
        <div />
      </Card>

      <Box sx={{ mt: 2 }}>
        <Button
          color="secondary"
          startIcon={<KeyboardArrowLeft />}
          LinkComponent={Link}
          href={`/${lang}/maps/${pin.map.id}`}
        >
          {dictionary['back to map']}
        </Button>
      </Box>

      <EditPinDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        currentPin={pin}
        map={map}
        pinProperties={pinProperties}
        onSaved={router.refresh}
      />

      <DeletePinDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        pin={pin}
        onDeleted={router.refresh}
      />

      <ReportDialog
        open={reportDialogOpen}
        onClose={() => setReportDialogOpen(false)}
        moderatableType="Pin"
        moderatableId={pin.id}
      />
    </>
  );
}
