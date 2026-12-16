'use client';

import { Search } from '@mui/icons-material';
import {
  Autocomplete,
  Box,
  InputAdornment,
  TextField,
  Typography
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import type { SearchResult } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { useSiteSearch } from '../../hooks/useSiteSearch.ts';
import { SEARCH_RESULT_GROUPS } from '../../utils/search.ts';
import SearchResultAvatar from './SearchResultAvatar.tsx';

function TopBarSearch() {
  const dictionary = useDictionary();
  const { push } = useRouter();

  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const deferredInputValue = useDeferredValue(inputValue);

  const { results, active, isLoading, failed } =
    useSiteSearch(deferredInputValue);

  const groupLabel = (option: SearchResult) => {
    const group = SEARCH_RESULT_GROUPS.find(({ type }) => type === option.type);

    return group ? dictionary[group.label] : '';
  };

  return (
    <Autocomplete
      fullWidth
      size="small"
      autoComplete
      includeInputInList
      forcePopupIcon={false}
      open={open && active}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      openOnFocus={false}
      clearOnBlur={false}
      handleHomeEndKeys={false}
      options={results}
      loading={isLoading}
      filterOptions={(candidates) => candidates}
      groupBy={groupLabel}
      getOptionLabel={(option: SearchResult) => option.name}
      getOptionKey={(option) => `${option.type}-${option.id}`}
      isOptionEqualToValue={(option, value) =>
        option.type === value.type && option.id === value.id
      }
      noOptionsText={
        failed ? dictionary['search failed'] : dictionary['no search results']
      }
      inputValue={inputValue}
      onInputChange={(_event, value) => setInputValue(value)}
      value={null}
      onChange={(_event, option) => {
        if (option) {
          push(option.href);
        }
      }}
      renderOption={({ key, ...props }, option) => (
        <Box key={key} component="li" {...props} sx={{ gap: 1.5 }}>
          <SearchResultAvatar
            result={option}
            alt=""
            sx={{ width: 32, height: 32 }}
          />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap>
              {option.name}
            </Typography>
            {option.detail && (
              <Typography
                variant="caption"
                component="div"
                noWrap
                sx={{
                  color: 'text.secondary'
                }}
              >
                {option.detail}
              </Typography>
            )}
          </Box>
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          type="search"
          placeholder={dictionary.search}
          aria-label={dictionary.search}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" color="action" />
                </InputAdornment>
              )
            }
          }}
        />
      )}
    />
  );
}

export default TopBarSearch;
