import React, { useCallback, useState } from 'react';
import { 
  View, Text, StyleSheet, ScrollView, ActivityIndicator, 
  TouchableOpacity 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getCargoDetails } from '../services/cargoService';
import { getPartyDetails } from '../services/partiesServices';
import { useUser, getPermissions } from '../context/UserContext';
import { getApiErrorMessage } from '../utils/apiError';
import { labelOf, idOf } from '../utils/format';
import { toNumber } from '../utils/cargoCharges';

const relationIdOf = (idField, relation) =>
  idOf(idField, relation && typeof relation === 'object' ? relation : null);
import colors from '../styles/colors';
import SkeletonLoader from '../components/SkeletonLoader';

export default function CargoDetailsScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const { id } = route.params;
  const { userData } = useUser();
  const { canEditCargo } = getPermissions(userData);
  
  const [cargo, setCargo] = useState(null);
  const [senderFull, setSenderFull] = useState(null);
  const [receiverFull, setReceiverFull] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Refetch on every focus so edits (web app or edit screen) show on return.
  useFocusEffect(
    useCallback(() => {
      fetchFullDetails();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id])
  );

  const fetchFullDetails = async () => {
    try {
      setError(null);
      const cargoRes = await getCargoDetails(id);
      const cargoData = cargoRes.data?.cargo || cargoRes.data?.data || cargoRes.data;
      if (!cargoData || !cargoData.id) throw new Error('Cargo not found.');
      setCargo(cargoData);

      // Inline party data first, then upgrade to the full records. allSettled:
      // one missing party must not hide the whole bill (it used to show an error).
      const senderId = relationIdOf(cargoData.sender_id, cargoData.sender);
      const receiverId = relationIdOf(cargoData.receiver_id, cargoData.receiver);
      setSenderFull(cargoData.sender && typeof cargoData.sender === 'object' ? cargoData.sender : null);
      setReceiverFull(cargoData.receiver && typeof cargoData.receiver === 'object' ? cargoData.receiver : null);

      const [sRes, rRes] = await Promise.allSettled([
        senderId ? getPartyDetails(senderId) : Promise.reject(new Error('no sender')),
        receiverId ? getPartyDetails(receiverId) : Promise.reject(new Error('no receiver')),
      ]);
      if (sRes.status === 'fulfilled') setSenderFull(sRes.value.data?.data || sRes.value.data);
      if (rRes.status === 'fulfilled') setReceiverFull(rRes.value.data?.data || rRes.value.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load cargo details.'));
    } finally {
      setLoading(false);
    }
  };

  const DetailSection = ({ title, children, icon }) => (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <MaterialCommunityIcons name={icon} size={20} color={colors.secondary} style={{marginRight: 8}} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );

  const PartyInfo = ({ title, party, fallbackName }) => {
    // Joining Address and City for "Full Details" view
    const address = [party?.address, party?.city].filter(Boolean).join(', ') || 'Address not available';
    return (
        <View style={styles.partyBox}>
            <Text style={styles.partyRole}>{title}</Text>
            <Text style={styles.partyName}>{party?.name || fallbackName || 'N/A'}</Text>
            <Text style={styles.partySubText}>ID: {party?.id || 'N/A'}</Text>
            <View style={styles.detailRow}>
                <MaterialCommunityIcons name="phone" size={14} color="#64748B" />
                <Text style={styles.detailText}>{party?.contact_number || party?.phone || 'No phone'}</Text>
            </View>
            <View style={styles.detailRow}>
                <MaterialCommunityIcons name="map-marker" size={14} color="#64748B" />
                <Text style={styles.detailText}>{address}</Text>
            </View>
        </View>
    );
  };

  const AmountRow = ({ label, value, isTotal = false }) => (
    <View style={[styles.amountRow, isTotal && styles.netTotalContainer]}>
      <Text style={[styles.amountLabel, isTotal && styles.netTotalLabel]}>{label}</Text>
      <Text style={[styles.amountValue, isTotal && styles.netTotalValue]}>
        {toNumber(value).toFixed(2)} SAR
      </Text>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <SkeletonLoader variant="details" count={3} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <MaterialCommunityIcons name="arrow-left" size={28} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>Booking {cargo?.booking_no || ''}</Text>
        {canEditCargo && cargo ? (
          <TouchableOpacity onPress={() => navigation.navigate('CargoEdit', { id })}>
            <MaterialCommunityIcons name="pencil" size={24} color={colors.primary} />
          </TouchableOpacity>
        ) : <View style={{ width: 24 }} />}
      </View>

      {error && !cargo ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <MaterialCommunityIcons name="alert-circle-outline" size={44} color="#EF4444" />
          <Text style={{ marginTop: 10, color: '#475569', textAlign: 'center' }}>{error}</Text>
          <TouchableOpacity onPress={() => { setLoading(true); fetchFullDetails(); }} style={{ marginTop: 14 }}>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* 1. PARTIES DETAILS (Full Details) */}
        <DetailSection title="Parties Details" icon="account-group">
          <PartyInfo title="Sender" party={senderFull} fallbackName={cargo?.sender_name} />
          <View style={styles.divider} />
          <PartyInfo title="Receiver" party={receiverFull} fallbackName={cargo?.receiver_name} />
        </DetailSection>

        {/* 2. SHIPMENT INFO */}
        <DetailSection title="Shipment Details" icon="truck-delivery">
            <View style={styles.infoGrid}>
                <View style={styles.infoItem}><Text style={styles.infoLabel}>Method</Text><Text style={styles.infoVal}>{labelOf(cargo?.shipping_method, '-')}</Text></View>
                <View style={styles.infoItem}><Text style={styles.infoLabel}>Type</Text><Text style={styles.infoVal}>{labelOf(cargo?.delivery_type, '-')}</Text></View>
                <View style={styles.infoItem}><Text style={styles.infoLabel}>Weight</Text><Text style={styles.infoVal}>{toNumber(cargo?.total_weight).toFixed(2)} kg</Text></View>
                <View style={styles.infoItem}><Text style={styles.infoLabel}>Status</Text><Text style={[styles.infoVal, {color: 'green'}]}>{labelOf(cargo?.status, '-')}</Text></View>
            </View>
        </DetailSection>

        {/* 3. AMOUNT VIEW (Subtotal, Bill Total, Net Total Only) */}
        <DetailSection title="Amount View" icon="cash-multiple">
          <AmountRow label="Subtotal" value={cargo?.total_cost} />
          <AmountRow label="Bill Total" value={cargo?.bill_charges} />
          <AmountRow label="Net Total" value={cargo?.net_total} isTotal={true} />
        </DetailSection>

        <View style={{ height: 40 }} />
      </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#eee' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#1e293b', fontFamily: 'InstrumentSans-Regular' },
  scrollContent: { padding: 16, backgroundColor: '#f8fafc' },
  section: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 16, elevation: 2, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 5 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 15, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', paddingBottom: 10 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: colors.secondary, textTransform: 'uppercase', fontFamily: 'InstrumentSans-Regular' },
  partyBox: { paddingVertical: 5 },
  partyRole: { fontSize: 10, fontWeight: 'bold', color: colors.primary, textTransform: 'uppercase', marginBottom: 4, fontFamily: 'InstrumentSans-Regular' },
  partyName: { fontSize: 16, fontWeight: 'bold', color: '#1e293b', fontFamily: 'InstrumentSans-Regular' },
  partySubText: { fontSize: 12, color: '#94a3b8', marginBottom: 8, fontFamily: 'InstrumentSans-Regular' },
  detailRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  detailText: { fontSize: 13, color: '#475569', marginLeft: 8, flex: 1, fontFamily: 'InstrumentSans-Regular' },
  divider: { height: 1, backgroundColor: '#f1f5f9', marginVertical: 15 },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  infoItem: { width: '48%', marginBottom: 12 },
  infoLabel: { fontSize: 10, color: '#94a3b8', fontWeight: 'bold', textTransform: 'uppercase', fontFamily: 'InstrumentSans-Regular' },
  infoVal: { fontSize: 14, fontWeight: '600', color: '#1e293b', marginTop: 2, fontFamily: 'InstrumentSans-Regular' },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  amountLabel: { fontSize: 14, color: '#64748b', fontWeight: '600', fontFamily: 'InstrumentSans-Regular' },
  amountValue: { fontSize: 15, color: '#1e293b', fontWeight: '700', fontFamily: 'InstrumentSans-Regular' },
  netTotalContainer: { marginTop: 10, paddingTop: 15, borderTopWidth: 2, borderTopColor: '#f1f5f9' },
  netTotalLabel: { fontSize: 16, color: '#1e293b', fontWeight: '800', fontFamily: 'InstrumentSans-Regular' },
  netTotalValue: { fontSize: 18, color: colors.primary, fontWeight: '900', fontFamily: 'InstrumentSans-Regular' }
});
