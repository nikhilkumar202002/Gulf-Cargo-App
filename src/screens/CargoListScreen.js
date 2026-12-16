import React, { useCallback, useEffect, useRef, useState } from 'react';
import { 
  View, Text, FlatList, StyleSheet, ActivityIndicator, 
  TouchableOpacity, RefreshControl, TextInput, Platform, StatusBar,
  Modal, Pressable 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { getCargoList, searchCargoByBookingNo } from '../services/cargoService';
import { generateInvoicePDF } from '../services/pdfGenerator';
import { useUser, getPermissions } from '../context/UserContext';
import { getApiErrorMessage } from '../utils/apiError';
import { formatLocalDate, formatLocalTime, labelOf } from '../utils/format';
import { toNumber } from '../utils/cargoCharges';
import colors from '../styles/colors';
import SkeletonLoader from '../components/SkeletonLoader';

const extractList = (response) => {
  const body = response?.data;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body)) return body;
  if (body?.data && typeof body.data === 'object') return [body.data];
  return [];
};

export default function CargoListScreen() {
  const navigation = useNavigation();
  const { userData } = useUser();
  const { canEditCargo, isSuperAdmin } = getPermissions(userData);
  // Same scoping as the Dashboard: branch users only see their branch's bills
  const branchFilter = isSuperAdmin ? null : userData?.branch_id || null;

  const [cargos, setCargos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState(null);
  const [billLoading, setBillLoading] = useState(false);

  const [menuVisible, setMenuVisible] = useState(false);
  const [selectedCargo, setSelectedCargo] = useState(null);

  const pageRef = useRef(1);
  const lastPageRef = useRef(1);
  const requestRef = useRef(0);       // ignore responses of superseded requests
  const searchTimerRef = useRef(null);
  const searchStateRef = useRef({ isSearching: false, query: '' });
  searchStateRef.current = { isSearching, query: searchQuery };

  const fetchCargos = useCallback(async (pageNum, { silent = false } = {}) => {
    const requestId = pageNum === 1 ? ++requestRef.current : requestRef.current;
    try {
      if (pageNum === 1 && !silent) setLoading(true);
      setError(null);
      const response = await getCargoList(pageNum, branchFilter);
      if (requestId !== requestRef.current) return;

      const list = extractList(response);
      const meta = response.data?.meta || {};

      if (pageNum === 1) {
        setCargos(list);
      } else {
        setCargos(prev => {
          const seen = new Set(prev.map(c => c.id));
          return [...prev, ...list.filter(c => !seen.has(c.id))];
        });
      }
      pageRef.current = pageNum;
      lastPageRef.current = meta.last_page || (list.length < 10 ? pageNum : pageNum + 1);
    } catch (e) {
      if (requestId !== requestRef.current) return;
      // Keep already-loaded rows when only "load more" fails
      if (pageNum === 1) {
        setError(getApiErrorMessage(e, 'Failed to load cargo list'));
        setCargos([]);
      }
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
      setLoadingMore(false);
    }
  }, [branchFilter]);

  const runSearch = useCallback(async (text) => {
    const requestId = ++requestRef.current;
    try {
      setLoading(true);
      setError(null);
      const response = await searchCargoByBookingNo(text);
      if (requestId !== requestRef.current) return; // a newer search/refresh won
      setCargos(extractList(response));
    } catch (e) {
      if (requestId !== requestRef.current) return;
      if (e.response?.status === 404) {
        setCargos([]);
      } else {
        setError(getApiErrorMessage(e, 'Search failed'));
        setCargos([]);
      }
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Refetch every time the screen gains focus (not only on first mount), so
  // edits made from the web app or the edit screen are reflected on return.
  useFocusEffect(
    useCallback(() => {
      const { isSearching: searching, query } = searchStateRef.current;
      if (searching && query.trim().length >= 3) runSearch(query.trim());
      else fetchCargos(1, { silent: true });
    }, [fetchCargos, runSearch])
  );

  useEffect(() => () => clearTimeout(searchTimerRef.current), []);

  // Debounced: one request after the user stops typing, not one per keystroke.
  const handleSearch = (text) => {
    setSearchQuery(text);
    clearTimeout(searchTimerRef.current);
    const query = text.trim();
    if (query.length === 0) {
      setIsSearching(false);
      fetchCargos(1);
      return;
    }
    if (query.length < 3) return;
    setIsSearching(true);
    searchTimerRef.current = setTimeout(() => runSearch(query), 400);
  };

  const handleLoadMore = () => {
    if (!isSearching && !loadingMore && !loading && pageRef.current < lastPageRef.current) {
      setLoadingMore(true);
      fetchCargos(pageRef.current + 1);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    if (isSearching && searchQuery.trim().length >= 3) runSearch(searchQuery.trim());
    else fetchCargos(1, { silent: true });
  };

  const handleMenuAction = async (action) => {
    setMenuVisible(false);
    if (!selectedCargo) return;

    if (action === 'view') {
      navigation.navigate('CargoDetails', { id: selectedCargo.id });
    } else if (action === 'edit' && canEditCargo) {
      navigation.navigate('CargoEdit', { id: selectedCargo.id });
    } else if (action === 'bill') {
      // Builds the bill from fresh /cargo/{id} data (not this list row).
      setBillLoading(true);
      try {
        await generateInvoicePDF(selectedCargo);
      } finally {
        setBillLoading(false);
      }
    }
  };

  const renderCard = ({ item }) => {
    const bookingNo = item.booking_no || `#${item.id}`;
    // Local date + time. The old code mixed a UTC date with a local time (wrong day
    // after midnight in KSA) and crashed the whole list on an unparseable date.
    // The list API sends the bill's own date ("2026-12-16") and time ("11:57:00");
    // prefer those, and only fall back to created_at.
    const dateStr = item.date ? formatLocalDate(item.date) || String(item.date) : formatLocalDate(item.created_at) || '-';
    const timeStr = item.time ? String(item.time).slice(0, 5) : formatLocalTime(item.created_at) || '--:--';
    
    // Safety check for boxes/weight
    const boxCount = item.no_of_boxes || (Array.isArray(item.boxes) ? item.boxes.length : 0);
    const totalWeight = item.total_weight || (Array.isArray(item.boxes) ? item.boxes.reduce((sum, box) => sum + parseFloat(box.weight || 0), 0) : 0);
    const weight = toNumber(totalWeight).toFixed(3);

    return (
      <TouchableOpacity 
        style={styles.card} 
        activeOpacity={0.9}
        onPress={() => { setSelectedCargo(item); setMenuVisible(true); }}
      >
        {/* Top Row: Invoice Label & Badge */}
        <View style={styles.cardHeader}>
            <View>
                <Text style={styles.invoiceLabel}>Invoice Number</Text>
                <Text style={styles.branchLabel} numberOfLines={1}>{labelOf(item.branch) || item.branch_name || userData?.branchName || 'Gulf Cargo'}</Text>
            </View>
            <View style={styles.invoiceBadge}>
                <Text style={styles.invoiceBadgeText}>{bookingNo}</Text>
            </View>
        </View>

        {/* --- DIVIDER LINE ADDED HERE --- */}
        <View style={styles.cardDivider} />

        {/* Middle Row: Date | Boxes | Weight */}
        <View style={styles.metaRow}>
            <Text style={styles.metaText}>{dateStr} | {timeStr}</Text>
            <Text style={styles.metaText}>{boxCount} Boxes | {weight} kg</Text>
        </View>

        {/* Bottom Row: Parties */}
        <View style={styles.partiesRow}>
            {/* Shipper */}
            <View style={styles.partyColumn}>
                <Text style={styles.partyLabel}>Shipper</Text>
                <Text style={styles.partyName} numberOfLines={1}>
                    {item.sender?.name || item.sender_name || 'N/A'}
                </Text>
            </View>

            {/* Arrow */}
            <View style={styles.arrowContainer}>
                <View style={styles.arrowLine} />
                <MaterialCommunityIcons name="arrow-right-thin" size={20} color="#ccc" />
            </View>

            {/* Consignee */}
            <View style={[styles.partyColumn, {alignItems: 'flex-end'}]}>
                <Text style={styles.partyLabel}>Consignee</Text>
                <Text style={styles.partyName} numberOfLines={1}>
                    {item.receiver?.name || item.receiver_name || 'N/A'}
                </Text>
            </View>
        </View>

        {/* Net Total Row */}
        <View style={styles.netTotalRow}>
            <Text style={styles.netTotalLabel}>Net Total</Text>
            <Text style={styles.netTotalValue}>SAR {toNumber(item.net_total).toFixed(2)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <>
      {/* Context Menu Modal */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setMenuVisible(false)}>
          <View style={styles.contextMenu}>
            <Text style={styles.menuTitle}>Actions: {selectedCargo?.booking_no}</Text>
            
            <TouchableOpacity style={styles.menuOption} onPress={() => handleMenuAction('view')}>
              <MaterialCommunityIcons name="eye-outline" size={22} color="#0F172A" />
              <Text style={styles.optionLabel}>View Details</Text>
            </TouchableOpacity>

            {canEditCargo && (
              <TouchableOpacity style={styles.menuOption} onPress={() => handleMenuAction('edit')}>
                <MaterialCommunityIcons name="pencil-outline" size={22} color="#0F172A" />
                <Text style={styles.optionLabel}>Edit Cargo</Text>
              </TouchableOpacity>
            )}
            
            <TouchableOpacity style={styles.menuOption} onPress={() => handleMenuAction('bill')}>
              <MaterialCommunityIcons name="file-document-outline" size={22} color="#0F172A" />
              <Text style={styles.optionLabel}>Generate Bill</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <StatusBar barStyle="dark-content" />
      
      {/* Search Header */}
      <View style={styles.headerContainer}>
        {/* Removed "All Cargo List" text if you want it cleaner like the search-only header in some UI, 
            but keeping per previous request. */}
        <Text style={styles.pageTitle}>All Cargo List</Text>
        <View style={styles.searchContainer}>
          <MaterialCommunityIcons name="magnify" size={20} color="#9CA3AF" style={{marginRight: 8}} />
          <TextInput 
            style={styles.searchInput}
            placeholder="Search by invoice number (min. 3 characters)"
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={handleSearch}
            autoCapitalize="none"
          />
        </View>
      </View>

      {error ? (
        <View style={styles.errorContainer}>
          <MaterialCommunityIcons name="alert-circle-outline" size={48} color="#EF4444" />
          <Text style={styles.errorTitle}>Error Loading Cargo</Text>
          <Text style={styles.errorMessage}>{error}</Text>
          <TouchableOpacity 
            style={styles.retryButton}
            onPress={() => {
              setError(null);
              if (isSearching && searchQuery.trim().length >= 3) runSearch(searchQuery.trim());
              else fetchCargos(1);
            }}
          >
            <Text style={styles.retryButtonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <SkeletonLoader variant="list" count={5} />
      ) : (
        <FlatList
          data={cargos}
          renderItem={renderCard}
          keyExtractor={(item, index) => item.id ? item.id.toString() : index.toString()}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4} 
          ListFooterComponent={loadingMore ? <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <MaterialCommunityIcons name="package-variant" size={48} color="#E2E8F0" />
              <Text style={styles.emptyTitle}>No shipments found</Text>
            </View>
          }
        />
      )}

    </SafeAreaView>

      {/* Bill generation takes a few requests: show progress instead of a silent wait */}
      <Modal visible={billLoading} transparent animationType="fade" onRequestClose={() => {}}>
        <View style={styles.modalOverlay}>
          <View style={styles.contextMenu}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.optionLabel, { textAlign: 'center', marginTop: 12 }]}>Preparing bill…</Text>
          </View>
        </View>
      </Modal>
  </>
);
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' }, // Light gray background
  
  // Header
  headerContainer: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 20 : 20,
    paddingBottom: 16,
  },
  pageTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 16,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'Roboto',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 48,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#111827',
    height: '100%',
  },

  // List
  listContent: { 
    padding: 16,
    paddingBottom: 100 
  },
  
  // Card
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    // Soft shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  
  // Card Header (Invoice info)
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8, // Reduced slightly to hug the divider
  },
  invoiceLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 2,
  },
  branchLabel: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  invoiceBadge: {
    backgroundColor: '#34339A', // Deep purple from screenshot
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  invoiceBadgeText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },

  // NEW DIVIDER STYLE
  cardDivider: {
    height: 1,
    backgroundColor: '#F3F4F6', // Very light gray divider
    marginVertical: 10,
  },

  // Meta Row (Date | Boxes)
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  metaText: {
    fontSize: 12,
    color: '#9CA3AF',
  },

  // Parties Row
  partiesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  partyColumn: {
    flex: 1,
  },
  partyLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444', // Red
    marginBottom: 2,
  },
  partyName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  
  // Arrow Divider
  arrowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 60,
  },
  arrowLine: {
    height: 1,
    backgroundColor: '#E5E7EB',
    flex: 1,
  },

  // Net Total Row
  netTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  netTotalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
  },
  netTotalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#34339A',
  },

  // Misc
  centerLoader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyState: { alignItems: 'center', marginTop: 100 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: '#6B7280', marginTop: 16 },
  errorContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  errorTitle: { fontSize: 18, fontWeight: '700', color: '#111827', marginTop: 16 },
  errorMessage: { fontSize: 14, color: '#6B7280', marginTop: 8, textAlign: 'center' },
  retryButton: { backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, marginTop: 20 },
  retryButtonText: { color: '#fff', fontWeight: '600', fontSize: 14 },

  // Modal
  modalOverlay: { 
    flex: 1, 
    backgroundColor: 'rgba(0,0,0,0.4)', 
    justifyContent: 'center', 
    alignItems: 'center',
    paddingHorizontal: 20
  },
  contextMenu: { 
    backgroundColor: '#FFF', 
    borderRadius: 16, 
    padding: 20,
    maxWidth: '90%',
    minWidth: 280
  },
  menuTitle: { fontSize: 13, fontWeight: '700', color: '#6B7280', marginBottom: 15, textTransform: 'uppercase' },
  menuOption: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  optionLabel: { fontSize: 15, color: '#111827', marginLeft: 12 },
});
