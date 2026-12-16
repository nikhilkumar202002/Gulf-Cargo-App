import React, { useState, useEffect } from 'react';
import { 
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, Platform 
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { 
  getActiveShipmentMethods, 
  getActiveDeliveryTypes, 
  getActivePaymentMethods 
} from '../../../services/coreServices'; 
import BottomSheetSelect from '../components/BottomSheetSelect'; 

export default function Step3Shipment({ data, update }) {
  const [shipmentMethods, setShipmentMethods] = useState([]);
  const [deliveryTypes, setDeliveryTypes] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [loadingMasterData, setLoadingMasterData] = useState(false);
  
  const [showShipMethod, setShowShipMethod] = useState(false);
  const [showDelType, setShowDelType] = useState(false);
  const [showPayMethod, setShowPayMethod] = useState(false);

  useEffect(() => {
    loadMasterData();
  }, []);

  const loadMasterData = async () => {
    setLoadingMasterData(true);
    try {
      const [smRes, dtRes, pmRes] = await Promise.all([
        getActiveShipmentMethods(),
        getActiveDeliveryTypes(),
        getActivePaymentMethods()
      ]);

      const smList = smRes.data?.data || smRes.data || [];
      const dtList = dtRes.data?.data || dtRes.data || [];
      const pmList = pmRes.data?.data || pmRes.data || [];

      setShipmentMethods(smList);
      setDeliveryTypes(dtList);
      setPaymentMethods(pmList);

      
      if (!data.shipping_method_id) {
        findAndSelect(smList, 'IND SEA', 'shipping_method_id', 'shipping_method_name');
      }

      if (!data.delivery_type_id) {
        findAndSelect(dtList, 'DOOR TO DOOR', 'delivery_type_id', 'delivery_type_name');
      }

      if (!data.payment_method_id) {
        findAndSelect(pmList, 'CASH', 'payment_method_id', 'payment_method_name');
      }

    } catch (e) {
    } finally {
      setLoadingMasterData(false);
    }
  };

  const findAndSelect = (list, targetName, idKey, nameKey) => {
    if (!list || list.length === 0) return;
    const normalize = (str) => str ? str.toString().replace(/\s+/g, '').toUpperCase() : '';
    const target = normalize(targetName);
    const foundItem = list.find(item => normalize(item.name) === target);

    if (foundItem) {
      setTimeout(() => {
        update(idKey, foundItem.id);
        update(nameKey, foundItem.name);
      }, 50); 
    }
  };


  const SelectionCard = ({ label, value, placeholder, icon, onPress }) => (
    <TouchableOpacity style={[styles.card, value && styles.selectedCard]} onPress={onPress} activeOpacity={0.82}>
      <View style={[styles.iconContainer, value && styles.selectedIconContainer]}>
        <MaterialCommunityIcons name={icon} size={24} color="#5B5FC7" />
      </View>
      <View style={styles.textContainer}>
        <Text style={styles.cardLabel}>{label}</Text>
        <Text style={[styles.cardValue, !value && styles.placeholderText]}>
          {value || placeholder}
        </Text>
      </View>
      {value ? (
        <View style={styles.checkBadge}>
          <MaterialCommunityIcons name="check" size={14} color="#fff" />
        </View>
      ) : (
        <MaterialCommunityIcons name="chevron-down" size={24} color="#9CA3AF" />
      )}
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      
      <Text style={styles.sectionHeader}>Shipment Details</Text>
      {loadingMasterData && <Text style={styles.helperText}>Loading available shipment options...</Text>}

      <SelectionCard 
        label="Shipment Method"
        value={data.shipping_method_name}
        placeholder="Choose the Shipment Method"
        icon="package-variant-closed"
        onPress={() => setShowShipMethod(true)}
      />

      <SelectionCard 
        label="Delivery Type"
        value={data.delivery_type_name}
        placeholder="Choose the Delivery Type"
        icon="truck-delivery-outline"
        onPress={() => setShowDelType(true)}
      />

      <SelectionCard 
        label="Payment Method"
        value={data.payment_method_name}
        placeholder="Choose the Payment Method"
        icon="wallet-outline"
        onPress={() => setShowPayMethod(true)}
      />

      <View style={styles.spacer} />

      <Text style={styles.sectionHeader}>LRL Tracking Code & Special Marks (Optional)</Text>

      <View style={styles.inputCard}>
        <TextInput 
          style={styles.textInput} 
          placeholder="Enter Tracking Code"
          placeholderTextColor="#9CA3AF"
          value={data.lrl_tracking_code}
          onChangeText={(t) => update('lrl_tracking_code', t)}
        />
      </View>

      <View style={[styles.inputCard, styles.textAreaCard]}>
        <TextInput 
          style={[styles.textInput, styles.textArea]} 
          placeholder="Any Special Instruction"
          placeholderTextColor="#9CA3AF"
          multiline
          textAlignVertical="top"
          value={data.special_remarks}
          onChangeText={(t) => update('special_remarks', t)}
        />
      </View>

      <View style={{height: 40}} />

      <BottomSheetSelect 
        visible={showShipMethod} 
        title="Select Shipment Method" 
        data={shipmentMethods} 
        onClose={() => setShowShipMethod(false)} 
        onSelect={(item) => { 
          update('shipping_method_id', item.id); 
          update('shipping_method_name', item.name); 
        }} 
      />
      
      <BottomSheetSelect 
        visible={showDelType} 
        title="Select Delivery Type" 
        data={deliveryTypes} 
        onClose={() => setShowDelType(false)} 
        onSelect={(item) => { 
          update('delivery_type_id', item.id); 
          update('delivery_type_name', item.name); 
        }} 
      />
      
      <BottomSheetSelect 
        visible={showPayMethod} 
        title="Select Payment Method" 
        data={paymentMethods} 
        onClose={() => setShowPayMethod(false)} 
        onSelect={(item) => { 
          update('payment_method_id', item.id); 
          update('payment_method_name', item.name); 
        }} 
      />

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 12,
    marginTop: 8,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'Roboto',
  },
  helperText: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: -6,
    marginBottom: 10,
    fontFamily: 'InstrumentSans-Regular',
  },
  spacer: {
    height: 16,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
  },
  selectedCard: {
    borderColor: '#C7D2FE',
    backgroundColor: '#FBFCFF',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  selectedIconContainer: {
    backgroundColor: '#E0E7FF',
  },
  textContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  cardLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 2,
  },
  cardValue: {
    fontSize: 12,
    color: '#6B7280',
  },
  placeholderText: {
    color: '#9CA3AF',
  },
  checkBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#34339A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    marginBottom: 12,
    justifyContent: 'center',
    height: 56,
  },
  textInput: {
    fontSize: 14,
    color: '#111827',
    height: '100%',
  },
  textAreaCard: {
    height: 140,
    paddingVertical: 16,
    justifyContent: 'flex-start',
  },
  textArea: {
    height: '100%',
    textAlignVertical: 'top',
  },
});
