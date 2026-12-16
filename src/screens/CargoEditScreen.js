import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  TextInput,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getCargoDetails, updateCargo } from '../services/cargoService';
import { getSenderParties, getReceiverParties } from '../services/partiesServices';
import {
  getActiveShipmentMethods,
  getActivePaymentMethods,
  getActiveDeliveryTypes,
} from '../services/coreServices';
import { useUser, getPermissions } from '../context/UserContext';
import BottomSheetSelect from './cargo_wizard/components/BottomSheetSelect';
import usePaginatedParties from '../hooks/usePaginatedParties';
import { CHARGE_ROWS, computeCharges, sumBoxWeights, toNumber } from '../utils/cargoCharges';
import { labelOf, idOf } from '../utils/format';
import { getApiErrorMessage } from '../utils/apiError';
import colors from '../styles/colors';
import SkeletonLoader from '../components/SkeletonLoader';

// ---------- pure helpers (no component state) ----------

const normalizeName = (value) => String(value || '').replace(/\s+/g, '').toUpperCase();

const listFrom = (res) => {
  const body = res?.data;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body)) return body;
  return [];
};

// A relation may arrive as an id, a numeric string, an object, or (wrongly for us) a
// display name. Never let a name or an object become the id: the old code did
// String(cargo.sender) which produced "[object Object]" -> NaN -> null sender on save.
const relationId = (idField, relation) => {
  const fromObject = relation && typeof relation === 'object' ? relation : null;
  const fromPrimitive = relation != null && /^\d+$/.test(String(relation)) ? relation : null;
  const id = idOf(idField, fromObject, fromPrimitive);
  return id === '' ? '' : String(id);
};

// Lookup ids come from the API lists. The old code mapped names to hard-coded ids
// ('IND SEA' -> '1', fallback '1'), which silently changed the method when ids differed.
const resolveLookupId = (list, idField, rawValue) => {
  const direct = relationId(idField, rawValue);
  if (direct) return direct;
  const wanted = normalizeName(labelOf(rawValue));
  if (!wanted) return '';
  const found = list.find((item) => normalizeName(item.name) === wanted);
  return found ? String(found.id) : '';
};

const emptyItem = (slno = '1') => ({ slno, name: '', qty: '1', weight: '', unit_price: '0', total_price: '0' });

const mapItem = (item, idx) => ({
  slno: String(item.slno || idx + 1),
  name: item.name || '',
  qty: String(item.qty ?? item.piece_no ?? '1'),
  weight: item.weight != null ? String(item.weight) : '',
  unit_price: String(item.unit_price ?? '0'),
  total_price: String(item.total_price ?? '0'),
});

const parseBoxWeights = (raw) => {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (e) { return {}; }
  }
  if (Array.isArray(value)) return Object.fromEntries(value.map((w, i) => [String(i + 1), w]));
  if (value && typeof value === 'object') return value;
  return {};
};

const hasValue = (v) => v !== undefined && v !== null && v !== '';

// box_weight is what both this app and the web app save, so it wins over any
// nested box.weight (which could be stale after a web edit).
const parseBoxes = (cargo) => {
  const boxWeights = parseBoxWeights(cargo.box_weight);
  const weightFor = (boxNum, fallback) =>
    hasValue(boxWeights[boxNum]) ? String(boxWeights[boxNum]) : hasValue(fallback) ? String(fallback) : '';

  let rawBoxes = cargo.boxes;
  if (typeof rawBoxes === 'string') {
    try { rawBoxes = JSON.parse(rawBoxes); } catch (e) { rawBoxes = null; }
  }
  if (rawBoxes && !Array.isArray(rawBoxes) && typeof rawBoxes === 'object') rawBoxes = Object.values(rawBoxes);

  if (Array.isArray(rawBoxes) && rawBoxes.length > 0) {
    return rawBoxes.map((box, index) => {
      const items = Array.isArray(box.items)
        ? box.items
        : box.items && typeof box.items === 'object' ? Object.values(box.items) : [];
      return {
        weight: weightFor(String(index + 1), box.weight),
        items: items.length ? items.map(mapItem) : [emptyItem()],
      };
    });
  }

  if (Array.isArray(cargo.items) && cargo.items.length > 0) {
    // Flat items: group them by box_number. The old code put every item into ONE
    // box, so saving a multi-box bill from the app collapsed it into a single box.
    const groups = new Map();
    cargo.items.forEach((item) => {
      const boxNum = String(item.box_number || item.box_no || 1);
      if (!groups.has(boxNum)) groups.set(boxNum, []);
      groups.get(boxNum).push(item);
    });
    const boxNums = [...groups.keys()].sort((a, b) => Number(a) - Number(b));
    return boxNums.map((boxNum) => {
      const items = groups.get(boxNum);
      const itemBoxWeight = items.find((it) => hasValue(it.box_weight))?.box_weight;
      const singleBoxFallback = boxNums.length === 1 ? cargo.total_weight : undefined;
      return {
        weight: weightFor(boxNum, hasValue(itemBoxWeight) ? itemBoxWeight : singleBoxFallback),
        items: items.map(mapItem),
      };
    });
  }

  return [{ weight: '', items: [emptyItem()] }];
};

const toDateInput = (value) => {
  const str = String(value || '');
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : str;
};

const toTimeInput = (value) => {
  const match = String(value || '').match(/(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : '';
};

const isValidDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());
const isValidTime = (value) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(value);

const intOrNull = (value) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
};

const buildForm = (cargo, lookups) => {
  const form = {
    branch_id: relationId(cargo.branch_id, cargo.branch),
    sender_id: relationId(cargo.sender_id, cargo.sender),
    receiver_id: relationId(cargo.receiver_id, cargo.receiver),
    shipping_method_id: resolveLookupId(lookups.shipping, cargo.shipping_method_id, cargo.shipping_method),
    payment_method_id: resolveLookupId(lookups.payment, cargo.payment_method_id, cargo.payment_method),
    delivery_type_id: resolveLookupId(lookups.delivery, cargo.delivery_type_id, cargo.delivery_type),
    date: toDateInput(cargo.date),
    time: toTimeInput(cargo.time) || '00:00',
    lrl_tracking_code: String(cargo.lrl_tracking_code || ''),
    special_remarks: String(cargo.special_remarks || ''),
    vat_percentage: cargo.vat_percentage,
  };
  // Load EVERY charge row from the bill. unit_rate_total_weight used to be skipped,
  // so the freight amount recalculated to 0 and saving wiped it from net_total.
  CHARGE_ROWS.forEach(({ key }) => {
    const qty = cargo[`quantity_${key}`];
    const rate = cargo[`unit_rate_${key}`];
    form[`quantity_${key}`] = hasValue(qty) ? String(toNumber(qty)) : '';
    form[`unit_rate_${key}`] = hasValue(rate) ? String(toNumber(rate)) : '';
  });

  // The API may return only totals (total_cost, bill_charges, vat_cost, net_total)
  // with no per-row breakdown. Recomputing from empty rows would save net_total = 0,
  // so seed the rows from the totals to reproduce them exactly.
  if (!hasChargeBreakdown(cargo)) {
    const weight = sumBoxWeights(parseBoxes(cargo)) || toNumber(cargo.total_weight);
    const totalCost = toNumber(cargo.total_cost);
    const billCharges = toNumber(cargo.bill_charges);
    const vatCost = toNumber(cargo.vat_cost);
    const discount = Math.round((totalCost + billCharges + vatCost - toNumber(cargo.net_total)) * 100) / 100;

    if (weight > 0 && totalCost) form.unit_rate_total_weight = String(Number((totalCost / weight).toFixed(6)));
    if (billCharges) form.carried_bill_charges = String(billCharges);
    if (vatCost) { form.quantity_vat_amount = '1'; form.unit_rate_vat_amount = String(vatCost); }
    if (discount > 0) { form.quantity_discount = '1'; form.unit_rate_discount = String(discount); }
  }
  return form;
};

const hasChargeBreakdown = (cargo) =>
  CHARGE_ROWS.some(({ key }) =>
    ['quantity_', 'unit_rate_', 'amount_'].some((prefix) => hasValue(cargo[`${prefix}${key}`]))
  );

export default function CargoEditScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const { id } = route.params;
  const { userData } = useUser();
  const { canEditCargo } = getPermissions(userData);

  const [cargo, setCargo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [formData, setFormData] = useState({});
  const [boxes, setBoxes] = useState([]);
  const [shippingMethodModalVisible, setShippingMethodModalVisible] = useState(false);
  const [paymentMethodModalVisible, setPaymentMethodModalVisible] = useState(false);
  const [deliveryTypeModalVisible, setDeliveryTypeModalVisible] = useState(false);
  const [senderModalVisible, setSenderModalVisible] = useState(false);
  const [receiverModalVisible, setReceiverModalVisible] = useState(false);
  const [shippingMethods, setShippingMethods] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [deliveryTypes, setDeliveryTypes] = useState([]);
  // Display names for the selected parties (they may not be on the first loaded page)
  const [partyNames, setPartyNames] = useState({ sender: '', receiver: '' });

  const senders = usePaginatedParties(getSenderParties);
  const receivers = usePaginatedParties(getReceiverParties);

  const chargeRows = CHARGE_ROWS;

  // --- Derived totals (never stored, so they can't drift from the inputs) ---
  const totalWeight = useMemo(() => sumBoxWeights(boxes), [boxes]);
  const charges = useMemo(
    () => computeCharges({ ...formData, quantity_total_weight: totalWeight }),
    [formData, totalWeight]
  );

  const fetchCargoDetails = useCallback(async () => {
    try {
      setLoading(true);
      const [cargoRes, ...lookupResults] = await Promise.all([
        getCargoDetails(id),
        ...[getActiveShipmentMethods(), getActivePaymentMethods(), getActiveDeliveryTypes()].map((p) =>
          p.catch(() => null)
        ),
      ]);
      const [shippingList, paymentList, deliveryList] = lookupResults.map(listFrom);
      setShippingMethods(shippingList);
      setPaymentMethods(paymentList);
      setDeliveryTypes(deliveryList);

      const cargoData = cargoRes.data?.cargo || cargoRes.data?.data || cargoRes.data;
      if (!cargoData || !cargoData.id) throw new Error('Cargo not found.');
      setCargo(cargoData);

      setFormData(buildForm(cargoData, { shipping: shippingList, payment: paymentList, delivery: deliveryList }));
      setBoxes(parseBoxes(cargoData));
      const nameOf = (relation, flatName) =>
        (relation && typeof relation === 'object' ? relation.name : '') || flatName || '';
      setPartyNames({
        sender: nameOf(cargoData.sender, cargoData.sender_name),
        receiver: nameOf(cargoData.receiver, cargoData.receiver_name),
      });
    } catch (error) {
      Alert.alert('Error', getApiErrorMessage(error, 'Could not load cargo details.'));
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  }, [id, navigation]);

  useEffect(() => {
    if (!canEditCargo) {
      Alert.alert('Not allowed', 'You do not have permission to edit cargo.');
      navigation.goBack();
      return;
    }
    fetchCargoDetails();
    senders.refresh();
    receivers.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, canEditCargo]);

  const setField = (field, value) => setFormData((prev) => ({ ...prev, [field]: value }));

  const handleDropdownSelect = (field, value) => setField(field, String(value));

  const getDropdownLabel = (selectedId, list, fallbackName) => {
    const item = list.find((d) => String(d.id) === String(selectedId));
    if (item) return item.name;
    return fallbackName || 'Select...';
  };

  const partyLabel = (type) => {
    const list = type === 'sender' ? senders.items : receivers.items;
    const selectedId = formData[`${type}_id`];
    const found = list.find((p) => String(p.id) === String(selectedId));
    return found?.name || partyNames[type] || (selectedId ? `Customer #${selectedId}` : `Select ${type === 'sender' ? 'Sender' : 'Receiver'}`);
  };

  const formatNumericDisplay = (value) => {
    const num = toNumber(value);
    if (!num) return '0';
    return num.toFixed(2).replace(/\.?0+$/, '');
  };

  // --- Box / item editing (immutable updates) ---
  const addBox = () => setBoxes((prev) => [...prev, { weight: '', items: [emptyItem()] }]);

  const removeBox = (index) => {
    if (boxes.length <= 1) {
      Alert.alert('Keep one box', 'A cargo bill needs at least one box.');
      return;
    }
    Alert.alert('Remove Box', `Remove Box ${index + 1} and its items?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => setBoxes((prev) => prev.filter((_, i) => i !== index)) },
    ]);
  };

  const updateBoxWeight = (boxIndex, weight) =>
    setBoxes((prev) => prev.map((box, i) => (i === boxIndex ? { ...box, weight } : box)));

  const addItem = (boxIndex) =>
    setBoxes((prev) => prev.map((box, i) => (
      i === boxIndex ? { ...box, items: [...box.items, emptyItem(String(box.items.length + 1))] } : box
    )));

  const removeItem = (boxIndex, itemIndex) =>
    setBoxes((prev) => prev.map((box, i) => (
      i === boxIndex && box.items.length > 1 ? { ...box, items: box.items.filter((_, j) => j !== itemIndex) } : box
    )));

  const updateItem = (boxIndex, itemIndex, field, value) =>
    setBoxes((prev) => prev.map((box, i) => (
      i === boxIndex
        ? { ...box, items: box.items.map((item, j) => (j === itemIndex ? { ...item, [field]: value } : item)) }
        : box
    )));

  const validate = () => {
    if (!formData.sender_id) return 'Please select a sender.';
    if (!formData.receiver_id) return 'Please select a receiver.';
    if (!formData.shipping_method_id) return 'Please select a shipping method.';
    if (!formData.payment_method_id) return 'Please select a payment method.';
    if (!isValidDate(formData.date)) return 'Enter the date as YYYY-MM-DD.';
    if (!isValidTime(formData.time)) return 'Enter the time as HH:MM (24-hour).';
    if (boxes.length === 0) return 'Add at least one box.';
    for (let i = 0; i < boxes.length; i++) {
      if (toNumber(boxes[i].weight) <= 0) return `Enter a valid weight for Box ${i + 1}.`;
      for (let j = 0; j < boxes[i].items.length; j++) {
        if (!String(boxes[i].items[j].name || '').trim()) return `Enter a name for Item ${j + 1} in Box ${i + 1}.`;
      }
    }
    return null;
  };

  const handleUpdate = async () => {
    if (updating) return;
    const problem = validate();
    if (problem) {
      Alert.alert('Check the form', problem);
      return;
    }

    try {
      setUpdating(true);

      const flatItems = [];
      const boxWeightsObj = {};
      boxes.forEach((box, index) => {
        const boxNum = String(index + 1);
        boxWeightsObj[boxNum] = toNumber(box.weight);
        box.items.forEach((item, itemIndex) => {
          flatItems.push({
            slno: String(itemIndex + 1),
            name: String(item.name || '').trim(),
            piece_no: toNumber(item.qty) || 1,
            unit_price: toNumber(item.unit_price),
            weight: toNumber(item.weight),
            total_price: toNumber(item.total_price),
            box_number: boxNum,
          });
        });
      });

      const payload = {
        branch_id: intOrNull(formData.branch_id),
        sender_id: intOrNull(formData.sender_id),
        receiver_id: intOrNull(formData.receiver_id),
        shipping_method_id: intOrNull(formData.shipping_method_id),
        payment_method_id: intOrNull(formData.payment_method_id),
        delivery_type_id: intOrNull(formData.delivery_type_id),
        date: formData.date,
        time: toTimeInput(formData.time),
        lrl_tracking_code: formData.lrl_tracking_code,
        special_remarks: formData.special_remarks,
        no_of_boxes: boxes.length,
        total_weight: totalWeight,
        quantity_total_weight: totalWeight,
        items: flatItems,
        box_weight: boxWeightsObj,
      };
      if (hasValue(formData.vat_percentage)) payload.vat_percentage = toNumber(formData.vat_percentage);

      CHARGE_ROWS.forEach(({ key, readOnlyQty }) => {
        if (!readOnlyQty) payload[`quantity_${key}`] = toNumber(formData[`quantity_${key}`]);
        payload[`unit_rate_${key}`] = toNumber(formData[`unit_rate_${key}`]);
      });
      // amounts, total_cost, bill_charges, vat_cost (used by the printed bill), net_total
      Object.entries(charges).forEach(([key, value]) => { payload[key] = toNumber(value); });

      // Never send null ids (e.g. an unknown delivery type) - that would clear the field.
      Object.keys(payload).forEach((key) => { if (payload[key] === null) delete payload[key]; });

      const response = await updateCargo(id, payload);
      if (response.data?.success === false) {
        Alert.alert('Error', response.data?.message || 'Failed to update cargo');
        return;
      }
      Alert.alert('Success', 'Cargo updated successfully', [
        { text: 'OK', onPress: () => navigation.goBack() }
      ]);
    } catch (error) {
      Alert.alert('Error', getApiErrorMessage(error, 'Failed to update cargo'));
    } finally {
      setUpdating(false);
    }
  };

  const SectionHeader = ({ title, icon }) => (
    <View style={styles.sectionHeader}>
      {icon && <MaterialCommunityIcons name={icon} size={18} color={colors.secondary} style={{marginRight: 8}} />}
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );

  const InputField = ({ label, value, onChangeText, placeholder, multiline = false, keyboardType = 'default' }) => (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.textArea]}
        placeholder={placeholder}
        placeholderTextColor="#BCCCDC"
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
        keyboardType={keyboardType}
      />
    </View>
  );

  // --- CHARGES RENDER HELPERS ---
  const renderChargesHeader = () => (
    <View style={styles.chargesHeaderRow}>
      <Text style={[styles.chargesHeaderText, styles.colCharges]}>Charges</Text>
      <Text style={[styles.chargesHeaderText, styles.colQty, {textAlign: 'center'}]}>Qty</Text>
      <Text style={[styles.chargesHeaderText, styles.colRate, {textAlign: 'center'}]}>Unit Rate</Text>
      <Text style={[styles.chargesHeaderText, styles.colAmount, {textAlign: 'right'}]}>Amount</Text>
    </View>
  );

  const renderChargeRow = (item) => {
    const qtyKey = `quantity_${item.key}`;
    const rateKey = `unit_rate_${item.key}`;
    const amountKey = `amount_${item.key}`;

    return (
      <View key={item.key} style={styles.chargeRowContainer}>
        {/* Label */}
        <Text style={styles.chargeRowLabel} numberOfLines={2}>{item.label}</Text>

        {/* Quantity Input */}
        <View style={styles.colQty}>
            <TextInput 
                style={[styles.chargeInput, item.readOnlyQty && styles.readOnlyChargeInput]}
                placeholder="0"
                keyboardType="numeric"
                value={item.readOnlyQty ? String(totalWeight) : String(formData[qtyKey] ?? '')}
                onChangeText={(t) => setField(qtyKey, t)}
                editable={!item.readOnlyQty}
                placeholderTextColor="#D1D5DB"
            />
        </View>

        {/* Unit Rate Input */}
        <View style={styles.colRate}>
             <TextInput 
                style={styles.chargeInput}
                placeholder="0.00"
                keyboardType="decimal-pad"
                value={String(formData[rateKey] ?? '')}
                onChangeText={(t) => setField(rateKey, t)}
                placeholderTextColor="#D1D5DB"
            />
        </View>

        {/* Calculated Amount */}
        <View style={styles.colAmount}>
             <Text style={styles.chargeAmountText}>
                {item.isDeduction && toNumber(charges[amountKey]) > 0 ? '-' : ''}{formatNumericDisplay(charges[amountKey])}
             </Text>
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <SkeletonLoader variant="form" count={4} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <MaterialCommunityIcons name="arrow-left" size={24} color="#000" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Edit Cargo</Text>
          <View style={{ width: 24 }} />
        </View>

        {/* SHIPMENT DETAILS SECTION */}
        <View style={styles.section}>
          <SectionHeader title="Shipment Details" icon="truck-delivery" />
          
          {/* Sender Dropdown */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Sender</Text>
            <TouchableOpacity
              style={styles.dropdownInput}
              onPress={() => setSenderModalVisible(true)}
            >
              <Text style={styles.dropdownText}>
                {partyLabel('sender')}
              </Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>

          {/* Receiver Dropdown */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Receiver</Text>
            <TouchableOpacity
              style={styles.dropdownInput}
              onPress={() => setReceiverModalVisible(true)}
            >
              <Text style={styles.dropdownText}>
                {partyLabel('receiver')}
              </Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>

          {/* Shipping Method Dropdown */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Shipping Method</Text>
            <TouchableOpacity
              style={styles.dropdownInput}
              onPress={() => setShippingMethodModalVisible(true)}
            >
              <Text style={styles.dropdownText}>{getDropdownLabel(formData.shipping_method_id, shippingMethods, labelOf(cargo?.shipping_method))}</Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>

          {/* Payment Method Dropdown */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Payment Method</Text>
            <TouchableOpacity
              style={styles.dropdownInput}
              onPress={() => setPaymentMethodModalVisible(true)}
            >
              <Text style={styles.dropdownText}>{getDropdownLabel(formData.payment_method_id, paymentMethods, labelOf(cargo?.payment_method))}</Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>

          {/* Delivery Type Dropdown */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Delivery Type</Text>
            <TouchableOpacity
              style={styles.dropdownInput}
              onPress={() => setDeliveryTypeModalVisible(true)}
            >
              <Text style={styles.dropdownText}>{getDropdownLabel(formData.delivery_type_id, deliveryTypes, labelOf(cargo?.delivery_type))}</Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>

          {/* Date Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Date</Text>
            <TextInput
              style={styles.input}
              placeholder="YYYY-MM-DD"
              value={formData.date}
              onChangeText={(value) => setFormData(prev => ({ ...prev, date: value }))}
            />
          </View>

          {/* Time Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Time</Text>
            <TextInput
              style={styles.input}
              placeholder="HH:MM"
              value={formData.time}
              onChangeText={(value) => setField('time', value.replace(/[^0-9:]/g, '').slice(0, 5))}
              onBlur={() => setField('time', toTimeInput(formData.time) || formData.time)}
              keyboardType="numbers-and-punctuation"
            />
          </View>
        </View>

        {/* Sender / Receiver pickers: searchable and paginated (the old modal only
            listed the first page in a non-scrolling view) */}
        <BottomSheetSelect
          visible={senderModalVisible}
          title="Select Sender"
          data={senders.items}
          onClose={() => setSenderModalVisible(false)}
          onSelect={(party) => {
            handleDropdownSelect('sender_id', party.id);
            setPartyNames((prev) => ({ ...prev, sender: party.name }));
          }}
          onEndReached={senders.loadMore}
          loadingMore={senders.loadingMore}
        />
        <BottomSheetSelect
          visible={receiverModalVisible}
          title="Select Receiver"
          data={receivers.items}
          onClose={() => setReceiverModalVisible(false)}
          onSelect={(party) => {
            handleDropdownSelect('receiver_id', party.id);
            setPartyNames((prev) => ({ ...prev, receiver: party.name }));
          }}
          onEndReached={receivers.loadMore}
          loadingMore={receivers.loadingMore}
        />

        {/* Shipping Method Modal */}
        <Modal
          visible={shippingMethodModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShippingMethodModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setShippingMethodModalVisible(false)}
          >
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Select Shipping Method</Text>
              {shippingMethods.map((method) => (
                <TouchableOpacity
                  key={method.id}
                  style={[
                    styles.modalOption,
                    String(formData.shipping_method_id) === String(method.id) && styles.modalOptionSelected,
                  ]}
                  onPress={() => {
                    handleDropdownSelect('shipping_method_id', method.id);
                    setShippingMethodModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      String(formData.shipping_method_id) === String(method.id) && styles.modalOptionTextSelected,
                    ]}
                  >
                    {method.name}
                  </Text>
                  {String(formData.shipping_method_id) === String(method.id) && (
                    <MaterialCommunityIcons name="check" size={20} color={colors.primary} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Payment Method Modal */}
        <Modal
          visible={paymentMethodModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setPaymentMethodModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setPaymentMethodModalVisible(false)}
          >
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Select Payment Method</Text>
              {paymentMethods.map((method) => (
                <TouchableOpacity
                  key={method.id}
                  style={[
                    styles.modalOption,
                    String(formData.payment_method_id) === String(method.id) && styles.modalOptionSelected,
                  ]}
                  onPress={() => {
                    handleDropdownSelect('payment_method_id', method.id);
                    setPaymentMethodModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      String(formData.payment_method_id) === String(method.id) && styles.modalOptionTextSelected,
                    ]}
                  >
                    {method.name}
                  </Text>
                  {String(formData.payment_method_id) === String(method.id) && (
                    <MaterialCommunityIcons name="check" size={20} color={colors.primary} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Delivery Type Modal */}
        <Modal
          visible={deliveryTypeModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setDeliveryTypeModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setDeliveryTypeModalVisible(false)}
          >
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Select Delivery Type</Text>
              {deliveryTypes.map((type) => (
                <TouchableOpacity
                  key={type.id}
                  style={[
                    styles.modalOption,
                    String(formData.delivery_type_id) === String(type.id) && styles.modalOptionSelected,
                  ]}
                  onPress={() => {
                    handleDropdownSelect('delivery_type_id', type.id);
                    setDeliveryTypeModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      String(formData.delivery_type_id) === String(type.id) && styles.modalOptionTextSelected,
                    ]}
                  >
                    {type.name}
                  </Text>
                  {String(formData.delivery_type_id) === String(type.id) && (
                    <MaterialCommunityIcons name="check" size={20} color={colors.primary} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* ITEMS SECTION */}
        <View style={styles.section}>
          <View style={styles.header}>
            <Text style={styles.title}>Boxes & Items</Text>
            <Text style={styles.summaryText}>{boxes.length} Boxes | {boxes.reduce((acc, box) => acc + box.items.length, 0)} Items</Text>
          </View>

          <View style={styles.sectionHeaderRow}>
            <View />
            <TouchableOpacity style={styles.addButton} onPress={addBox}>
              <MaterialCommunityIcons name="plus" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          {boxes.map((box, boxIndex) => (
            <View key={boxIndex} style={styles.boxCard}>
              {/* Box Header */}
              <View style={styles.boxHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={styles.boxIconContainer}>
                    <MaterialCommunityIcons name="cube-outline" size={20} color={colors.primary} />
                  </View>
                  <Text style={styles.boxTitle}>Box {boxIndex + 1}</Text>
                </View>
                {boxes.length > 1 && (
                  <TouchableOpacity onPress={() => removeBox(boxIndex)} style={styles.deleteBoxBtn}>
                    <MaterialCommunityIcons name="trash-can-outline" size={18} color="#EF4444" />
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.divider} />

              {/* Box Weight Input */}
              <View style={styles.weightRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={styles.label}>Total Box Weight (KG)</Text>
                  <Text style={{ color: '#EF4444', marginLeft: 2 }}>*</Text>
                </View>
                <TextInput
                  style={[styles.weightInput, (!box.weight || parseFloat(box.weight) <= 0) && { borderWidth: 1, borderColor: '#FCA5A5' }]}
                  placeholder="Enter weight"
                  keyboardType="numeric"
                  value={String(box.weight)}
                  onChangeText={(t) => updateBoxWeight(boxIndex, t)}
                />
              </View>

              {/* Items List */}
              <View style={styles.itemsContainer}>
                {box.items.map((item, itemIndex) => (
                  <View key={itemIndex} style={styles.itemRow}>
                    {/* ITEM NAME */}
                    <View style={{ flex: 3, marginRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                        <Text style={styles.itemLabel}>Item Name</Text>
                        <Text style={{ color: '#EF4444', fontSize: 10, marginLeft: 2 }}>*</Text>
                      </View>
                      <TextInput
                        style={[styles.itemInput, (!item.name || item.name.trim() === "") && { borderColor: '#FCA5A5' }]}
                        placeholder="Enter item name"
                        value={item.name}
                        onChangeText={(t) => updateItem(boxIndex, itemIndex, 'name', t)}
                      />
                    </View>

                    {/* QTY */}
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.itemLabel}>Qty</Text>
                      <TextInput
                        style={[styles.itemInput, { textAlign: 'center' }]}
                        placeholder="0"
                        keyboardType="numeric"
                        value={String(item.qty)}
                        onChangeText={(t) => updateItem(boxIndex, itemIndex, 'qty', t)}
                      />
                    </View>

                    {/* WEIGHT (KG) */}
                    <View style={{ flex: 1.2 }}>
                      <Text style={styles.itemLabel}>KG</Text>
                      <TextInput
                        style={[styles.itemInput, { textAlign: 'center' }]}
                        placeholder="0"
                        keyboardType="numeric"
                        value={String(item.weight)}
                        onChangeText={(t) => updateItem(boxIndex, itemIndex, 'weight', t)}
                      />
                    </View>

                    {/* Remove Item Button (Small X) */}
                    {box.items.length > 1 && (
                      <TouchableOpacity onPress={() => removeItem(boxIndex, itemIndex)} style={styles.deleteItemBtn}>
                        <MaterialCommunityIcons name="close" size={16} color="#999" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}

                <TouchableOpacity style={styles.addItemBtn} onPress={() => addItem(boxIndex)}>
                  <MaterialCommunityIcons name="plus" size={20} color={colors.primary} />
                  <Text style={styles.addItemText}>Add Item</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}

          {boxes.length === 0 && (
            <View style={styles.emptyStateBox}>
              <MaterialCommunityIcons name="package-variant-closed" size={40} color="#D1D5DB" />
              <Text style={styles.emptyStateText}>No boxes added</Text>
            </View>
          )}
        </View>

        {/* CHARGES & FEES SECTION */}
        <View style={styles.section}>
          <SectionHeader title="Charges & Fees" icon="calculator" />
          {cargo && !hasChargeBreakdown(cargo) ? (
            <Text style={{ color: '#92400E', backgroundColor: '#FFFBEB', borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 12 }}>
              This bill only has totals saved, so they were loaded as the freight rate per kg and VAT. Its existing bill charges are kept as they are. The net total is unchanged until you edit a value.
            </Text>
          ) : null}
          
          {/* Main Charges Table */}
          <View style={styles.chargesCard}>
            {renderChargesHeader()}
            <View style={styles.chargesDivider} />
            <View style={{paddingVertical: 10}}>
                 {chargeRows.map(row => renderChargeRow(row))}
            </View>
          </View>

          {/* Footer Summary */}
          <View style={styles.chargesFooterCard}>
            
            {/* No of Boxes Row */}
            <View style={styles.chargesFooterRow}>
                 <Text style={styles.chargesFooterLabel}>No. Of Boxes</Text>
                 <View style={styles.boxCountContainer}>
                     <Text style={styles.boxCountText}>{boxes.length}</Text>
                 </View>
            </View>

            {/* Total Amount Row */}
            <View style={[styles.chargesFooterRow, {marginTop: 15}]}>
                 <Text style={styles.totalLabel}>Total Amount</Text>
                 <View style={{flexDirection: 'row', alignItems: 'baseline'}}>
                    <Text style={styles.totalValue}>{formatNumericDisplay(charges.net_total)}</Text>
                    <Text style={styles.currency}> SAR</Text>
                 </View>
            </View>
          </View>
        </View>

        {/* FINANCIAL DETAILS SECTION */}
        <View style={styles.section}>
          <SectionHeader title="Financial Details" icon="cash-multiple" />
          <View style={styles.twoColRow}>
            <View style={styles.halfField}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Total Cost</Text>
                <View style={styles.readOnlyInput}>
                  <Text style={styles.readOnlyText}>{formatNumericDisplay(charges.total_cost)}</Text>
                </View>
              </View>
            </View>
            <View style={styles.halfField}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Bill Charges</Text>
                <View style={styles.readOnlyInput}>
                  <Text style={styles.readOnlyText}>{formatNumericDisplay(charges.bill_charges)}</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.netTotalContainer}>
            <Text style={styles.netTotalLabel}>Net Total</Text>
            <Text style={styles.netTotalValue}>{formatNumericDisplay(charges.net_total)}</Text>
          </View>
        </View>

        {/* ACTION BUTTONS */}
        <View style={styles.actionContainer}>
          <TouchableOpacity 
            style={styles.cancelBtn}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.updateBtn, updating && styles.updateBtnDisabled]}
            onPress={handleUpdate}
            disabled={updating}
          >
            {updating ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <MaterialCommunityIcons name="check" size={20} color="#fff" />
                <Text style={styles.updateBtnText}>Update Cargo</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FB',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
    paddingVertical: 12,
    paddingTop: 60,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000',
    fontFamily: 'InstrumentSans-Bold',
  },
  section: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.secondary,
    fontFamily: 'InstrumentSans-Bold',
  },
  chargesSubHeader: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 10,
    marginBottom: 8,
    fontFamily: 'InstrumentSans-Regular',
  },
  fieldGroup: {
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 6,
    fontFamily: 'InstrumentSans-Regular',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: 'InstrumentSans-Regular',
    color: '#1F2937',
    backgroundColor: '#F9FAFB',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 0,
  },
  halfField: {
    flex: 1,
  },
  boxContainer: {
    marginBottom: 12,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#fff',
  },
  boxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#F3F4F6',
  },
  boxHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  boxTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
    marginLeft: 8,
    fontFamily: 'InstrumentSans-Bold',
  },
  boxBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 10,
  },
  boxBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#fff',
    fontFamily: 'InstrumentSans-Regular',
  },
  boxWeight: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    fontFamily: 'InstrumentSans-Regular',
  },
  boxContent: {
    padding: 12,
    backgroundColor: '#F9FAFB',
  },
  itemCard: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  itemNumber: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    fontFamily: 'InstrumentSans-Bold',
  },
  itemId: {
    fontSize: 11,
    fontWeight: '500',
    color: '#9CA3AF',
    fontFamily: 'InstrumentSans-Regular',
  },
  itemDivider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginBottom: 10,
  },
  itemSummary: {
    backgroundColor: '#fff',
    borderRadius: 6,
    padding: 10,
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    fontFamily: 'InstrumentSans-Regular',
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    fontFamily: 'InstrumentSans-Bold',
  },
  emptyStateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 30,
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderStyle: 'dashed',
  },
  emptyStateText: {
    fontSize: 13,
    color: '#9CA3AF',
    marginTop: 8,
    fontFamily: 'InstrumentSans-Regular',
  },
  actionContainer: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  cancelBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
    fontFamily: 'InstrumentSans-Regular',
  },
  updateBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    elevation: 2,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  updateBtnDisabled: {
    opacity: 0.7,
  },
  updateBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
    fontFamily: 'InstrumentSans-Regular',
  },
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dropdownInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: 'InstrumentSans-Regular',
    color: '#1F2937',
    backgroundColor: '#F9FAFB',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dropdownText: {
    fontSize: 14,
    fontFamily: 'InstrumentSans-Regular',
    color: '#1F2937',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
    maxHeight: '60%',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 16,
    fontFamily: 'InstrumentSans-Bold',
  },
  modalOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  modalOptionSelected: {
    backgroundColor: colors.primary + '15',
    borderColor: colors.primary,
  },
  modalOptionText: {
    fontSize: 14,
    fontFamily: 'InstrumentSans-Regular',
    color: '#64748B',
  },
  modalOptionTextSelected: {
    color: colors.primary,
    fontWeight: '600',
    fontFamily: 'InstrumentSans-SemiBold',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  addButton: {
    backgroundColor: colors.primary,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
  },
  deleteItemButton: {
    padding: 4,
  },
  deleteBoxButton: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 36,
    height: 36,
    marginLeft: 8,
    marginTop: 32,
  },
  boxWeightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  readOnlyInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    minHeight: 44,
  },
  readOnlyText: {
    fontSize: 14,
    fontFamily: 'InstrumentSans-Regular',
    color: '#64748B',
    fontWeight: '600',
  },
  netTotalContainer: {
    backgroundColor: colors.primary + '10',
    borderRadius: 10,
    padding: 14,
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: colors.primary,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  netTotalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
    fontFamily: 'InstrumentSans-Bold',
  },
  netTotalValue: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.primary,
    fontFamily: 'InstrumentSans-Bold',
  },
  boxCard: { 
    backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 16,
    elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 6,
  },
  boxIconContainer: { marginRight: 10 },
  deleteBoxBtn: { 
    width: 32, height: 32, borderRadius: 16, backgroundColor: '#FEE2E2', 
    justifyContent: 'center', alignItems: 'center' 
  },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginBottom: 16 },
  weightRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  label: { fontSize: 14, fontWeight: '600', color: '#111827', fontFamily: 'InstrumentSans-Regular' },
  weightInput: { 
    backgroundColor: '#F3F4F6', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, 
    width: 100, textAlign: 'right', fontSize: 15, color: '#111827', fontFamily: 'InstrumentSans-Regular'
  },
  itemsContainer: { },
  itemRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 12 },
  itemLabel: { fontSize: 11, color: '#6B7280', marginBottom: 6, fontFamily: 'InstrumentSans-Regular' },
  itemInput: { 
    backgroundColor: '#F9FAFB', borderRadius: 8, paddingHorizontal: 12, height: 44, 
    fontSize: 14, color: '#111827', borderWidth: 1, borderColor: '#F3F4F6', fontFamily: 'InstrumentSans-Regular'
  },
  deleteItemBtn: { marginLeft: 8, marginBottom: 12, padding: 4 },
  addItemBtn: { 
    backgroundColor: '#E0E7FF', borderRadius: 8, height: 48, 
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 8 
  },
  addItemText: { color: colors.primary, fontWeight: '600', fontSize: 15, marginLeft: 6, fontFamily: 'InstrumentSans-Regular' },
  title: { fontSize: 16, fontWeight: '600', color: '#111827', fontFamily: 'InstrumentSans-Regular' },
  summaryText: { fontSize: 13, color: '#9CA3AF', fontFamily: 'InstrumentSans-Regular' },
  chargesCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
    marginBottom: 16,
  },
  chargesHeaderRow: { flexDirection: 'row', marginBottom: 12, alignItems: 'center' },
  chargesHeaderText: { fontSize: 13, fontWeight: '600', color: '#111827', fontFamily: 'InstrumentSans-Regular' },
  chargesDivider: { height: 1, backgroundColor: '#F3F4F6', marginHorizontal: -16 },
  colCharges: { flex: 2.5, paddingRight: 8 },
  colQty: { width: 50, alignItems: 'center' },
  colRate: { width: 70, alignItems: 'center', marginLeft: 8 },
  colAmount: { width: 60, alignItems: 'flex-end', marginLeft: 4 },
  chargeRowContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginBottom: 14,
    height: 38 
  },
  chargeRowLabel: { 
    flex: 2.5, 
    fontSize: 13, 
    color: '#111827', 
    paddingRight: 8,
    fontFamily: 'InstrumentSans-Regular'
  },
  chargeInput: {
    width: '100%',
    height: 38,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 6,
    textAlign: 'center',
    fontSize: 13,
    color: '#111827',
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontFamily: 'InstrumentSans-Regular'
  },
  readOnlyChargeInput: {
    backgroundColor: '#E5E7EB',
    color: '#111827',
    borderColor: '#E5E7EB'
  },
  chargeAmountText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444',
    fontFamily: 'InstrumentSans-Bold'
  },
  chargesFooterCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
  },
  chargesFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  chargesFooterLabel: {
    fontSize: 14,
    color: '#111827',
    fontWeight: '500',
    fontFamily: 'InstrumentSans-Regular'
  },
  boxCountContainer: {
    backgroundColor: '#E5E7EB',
    borderRadius: 6,
    width: 60,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center'
  },
  boxCountText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
    fontFamily: 'InstrumentSans-Regular'
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#111827',
    fontFamily: 'InstrumentSans-Regular'
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#EF4444',
    fontFamily: 'InstrumentSans-Bold'
  },
  currency: {
    fontSize: 13,
    color: '#9CA3AF',
    fontWeight: '500',
    fontFamily: 'InstrumentSans-Regular'
  }
});
