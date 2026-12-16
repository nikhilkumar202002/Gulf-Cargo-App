import { useCallback, useRef, useState } from 'react';
import { getApiErrorMessage } from '../utils/apiError';

const parsePage = (res, pageNum) => {
  const body = res?.data;
  const rawList = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
  const meta = body?.meta || body?.pagination || body || {};
  const lastPage =
    Number(meta.last_page || meta.total_pages) ||
    (rawList.length < 10 ? pageNum : pageNum + 1);
  return { list: rawList, lastPage };
};

const mergeUnique = (prev, next) => {
  const seen = new Set(prev.map((p) => p.id));
  return [...prev, ...next.filter((p) => !seen.has(p.id))];
};

// Paginated party list (senders or receivers) with load-more and refresh.
// `fetcher(page)` must return the axios response of GET /parties.
export default function usePaginatedParties(fetcher) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const pageRef = useRef(1);
  const lastPageRef = useRef(1);
  const requestRef = useRef(0);
  const busyRef = useRef(false);

  const refresh = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetcher(1);
      if (requestId !== requestRef.current) return;
      const { list, lastPage } = parsePage(res, 1);
      pageRef.current = 1;
      lastPageRef.current = lastPage;
      setItems(list);
    } catch (e) {
      if (requestId !== requestRef.current) return;
      setError(getApiErrorMessage(e, 'Failed to load customers.'));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [fetcher]);

  const loadMore = useCallback(async () => {
    if (busyRef.current || pageRef.current >= lastPageRef.current) return;
    busyRef.current = true;
    const requestId = requestRef.current;
    const nextPage = pageRef.current + 1;
    setLoadingMore(true);
    try {
      const res = await fetcher(nextPage);
      if (requestId !== requestRef.current) return; // a refresh happened meanwhile
      const { list, lastPage } = parsePage(res, nextPage);
      pageRef.current = nextPage;
      lastPageRef.current = lastPage;
      setItems((prev) => mergeUnique(prev, list));
    } catch (e) {
      // keep what we have; the next scroll will retry
    } finally {
      busyRef.current = false;
      setLoadingMore(false);
    }
  }, [fetcher]);

  return { items, setItems, loading, loadingMore, error, refresh, loadMore };
}
