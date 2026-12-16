'use client';

import {
  Button,
  Card,
  CardActions,
  CardContent,
  Typography
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useContext, useState } from 'react';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import DeleteAccountDialog from './DeleteAccountDialog.tsx';

function DeleteAccountCard() {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const { push } = useRouter();

  const { authenticated, signOut } = useContext(AuthContext);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const handleDeleted = async () => {
    try {
      await signOut();
    } finally {
      push(localePath('/'));
    }
  };

  return (
    <>
      <Card>
        <CardContent>
          <Typography variant="h5" component="h2" gutterBottom color="error">
            {dictionary['delete account']}
          </Typography>
          <Typography
            component="p"
            sx={{
              color: 'text.secondary'
            }}
          >
            {dictionary['delete account summary']}
          </Typography>
        </CardContent>
        <CardActions>
          <Button
            variant="outlined"
            onClick={() => setDeleteDialogOpen(true)}
            disabled={!authenticated}
            color="error"
          >
            {dictionary.delete}
          </Button>
        </CardActions>
      </Card>

      <DeleteAccountDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onDeleted={handleDeleted}
      />
    </>
  );
}

export default DeleteAccountCard;
