import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { 
  View, Text, TouchableOpacity, StyleSheet, Alert, 
  ActivityIndicator, KeyboardAvoidingView, Platform, StatusBar, ScrollView 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useUser } from '../context/UserContext';
import { createCargo, getNextInvoiceNumber } from '../services/cargoService';
import { useNavigation } from '@react-navigation/native';
import { computeCharges, sumBoxWeights, toNumber } from '../utils/cargoCharges';
import { formatLocalDate } from '../utils/format';
import { getApiErrorMessage } from '../utils/apiError';

// --- IMPORT STEPS ---
import Step1Collection from './cargo_wizard/steps/Step1Collection';
import Step2Parties from './cargo_wizard/steps/Step2Parties';
import Step3Shipment from './cargo_wizard/steps/Step3Shipment';
import Step4Items from './cargo_wizard/steps/Step4Items';
import Step5Charges from './cargo_wizard/steps/Step5Charges';
import Step6Review from './cargo_wizard/steps/Step6Review';

const REQUIRED_FIELDS = {
  branch_id: 'Branch',
  sender_id: 'Sender',
  receiver_id: 'Receiver',
  collected_by_id: 'Collected by',
  shipping_method_id: 'Shipment method',
  payment_method_id: 'Payment method',
};

export default function CargoScreen() {
  const navigation = useNavigation();
  const { userData } = useUser();
  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const submittingRef = useRef(false);
  const totalSteps = 6;
  const stepTitles = ['Cargo Items', 'Parties', 'Shipment', 'Charges', 'Collection', 'Review'];

  const branchId = userData?.branch_id || '';
  const branchName = userData?.branchName || '';
  const userId = userData?.id || '';

  useLayoutEffect(() => {
    StatusBar.setHidden(false, 'slide');
  }, []);

  const getInitialState = useCallback(() => ({
    branch_id: branchId, branch_name: branchName, booking_no: '', sender_id: '', receiver_id: '',
    shipping_method_id: '', payment_method_id: '', status_id: 1,
    date: new Date(),
    time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    collected_by_id: '', name_id: userId, lrl_tracking_code: '', delivery_type_id: '',
    special_remarks: '',
    total_cost: 0, bill_charges: 0, vat_percentage: 15.0, vat_cost: 0, 
    net_total: 0, total_amount: 0, total_weight: 0,
    
    quantity_total_weight: 0, unit_rate_total_weight: 0, amount_total_weight: 0,
    quantity_duty: 0, unit_rate_duty: 0, amount_duty: 0,
    quantity_packing_charge: 0, unit_rate_packing_charge: 0, amount_packing_charge: 0,
    quantity_additional_packing_charge: 0, unit_rate_additional_packing_charge: 0, amount_additional_packing_charge: 0,
    quantity_insurance: 0, unit_rate_insurance: 0, amount_insurance: 0,
    quantity_awb_fee: 1, unit_rate_awb_fee: 0, amount_awb_fee: 0,
    // VAT uses the same *_vat keys as the Charges step, the edit screen and the API.
    // (It used to be *_vat_amount here, so the submitted VAT could differ from the screen.)
    quantity_vat: 1, unit_rate_vat: 0, amount_vat: 0,
    quantity_volume_weight: 0, unit_rate_volume_weight: 0, amount_volume_weight: 0,
    quantity_discount: 0, unit_rate_discount: 0, amount_discount: 0,
    quantity_other_charges: 0, unit_rate_other_charges: 0, amount_other_charges: 0,
    
    boxes: [{ weight: '', items: [{ name: '', qty: '1', weight: '' }] }], no_of_pieces: 0, sender: null, receiver: null, collected_by: null 
  }), [branchId, branchName, userId]);

  const [formData, setFormData] = useState(getInitialState);

  const loadNextInvoiceNumber = useCallback(async (bId) => {
    if (!bId) return;

    setInvoiceLoading(true);
    try {
      const nextInvoiceNumber = await getNextInvoiceNumber(bId);
      setFormData(prev => ({ ...prev, booking_no: nextInvoiceNumber || prev.booking_no }));
    } catch (error) {
      // Leave the number empty; the server can still assign one.
    } finally {
      setInvoiceLoading(false);
    }
  }, []);

  // Keep branch / user in sync when the profile loads, WITHOUT wiping the form.
  useEffect(() => {
    setFormData(prev => ({ ...prev, branch_id: branchId, branch_name: branchName, name_id: userId }));
  }, [branchId, branchName, userId]);

  // On focus only refresh the suggested invoice number (others may have created bills).
  // The old code reset the whole form here, so switching tabs mid-bill lost everything.
  useFocusEffect(
    useCallback(() => {
      loadNextInvoiceNumber(branchId);
    }, [branchId, loadNextInvoiceNumber])
  );

  const updateFormData = useCallback((key, value) => setFormData(prev => ({ ...prev, [key]: value })), []);

  const resetForm = () => {
    setFormData(getInitialState());
    setCurrentStep(1);
  };

  const handleSubmitInvoice = async () => {
    if (submittingRef.current) return;

    const totalWeight = sumBoxWeights(formData.boxes);
    const charges = computeCharges({ ...formData, quantity_total_weight: totalWeight });
    const boxWeightArr = formData.boxes.map(box => toNumber(box.weight).toString());

    const submitData = {
      ...formData,
      ...charges,
      booking_no: formData.booking_no,
      date: formatLocalDate(formData.date) || formatLocalDate(new Date()), // YYYY-MM-DD, local
      sender_id: formData.sender?.id || formData.sender_id,
      receiver_id: formData.receiver?.id || formData.receiver_id,
      collected_by_id: formData.collected_by?.id || formData.collected_by_id,
      branch_id: formData.branch_id || branchId,
      total_weight: totalWeight.toFixed(2),
      quantity_total_weight: totalWeight,
      box_weight: boxWeightArr,
      no_of_boxes: formData.boxes.length,
      no_of_pieces: formData.boxes.length,
      vat_percentage: toNumber(formData.vat_percentage).toFixed(2),
      // Legacy aliases of the VAT row, kept in case the API still reads them
      quantity_vat_amount: formData.quantity_vat,
      unit_rate_vat_amount: formData.unit_rate_vat,
      amount_vat_amount: charges.amount_vat,
      items: formData.boxes.flatMap((box, boxIndex) => 
        box.items.map((item, itemIndex) => ({
          slno: itemIndex + 1,
          box_number: boxIndex + 1,
          name: String(item.name || '').trim(),
          piece_no: toNumber(item.qty) || 1,
          weight: toNumber(item.weight).toFixed(2),
          unit_price: toNumber(item.unit_price).toFixed(2),
          total_price: toNumber(item.total_price).toFixed(2),
          box_weight: toNumber(box.weight).toFixed(2)
        }))
      ),
    };
    
    const missing = Object.keys(REQUIRED_FIELDS).filter(field => !submitData[field]);
    if (missing.length > 0) {
      Alert.alert("Missing information", `Please fill in: ${missing.map(f => REQUIRED_FIELDS[f]).join(', ')}`);
      return;
    }
    
    submittingRef.current = true;
    setLoading(true);
    try {
      const response = await createCargo(submitData);
      if (response.data?.success === false) {
        Alert.alert("Error", response.data?.message || "Failed to create cargo");
        return;
      }
      Alert.alert("Success", submitData.booking_no
        ? `Cargo ${submitData.booking_no} created successfully!`
        : "Cargo created successfully!");
      resetForm();
      loadNextInvoiceNumber(branchId);
      navigation.navigate('History');
    } catch (error) {
      Alert.alert("Error", getApiErrorMessage(error, "Failed to create cargo"));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleNext = () => {
    if (currentStep === 1) {
      if (!formData.boxes || formData.boxes.length === 0) {
        return Alert.alert("Required", "Please add at least one box");
      }
      for (let i = 0; i < formData.boxes.length; i++) {
        const box = formData.boxes[i];
        if (toNumber(box.weight) <= 0) {
          return Alert.alert("Required", `Please enter a valid weight for Box ${i + 1}`);
        }
        if (!box.items || box.items.length === 0) {
          return Alert.alert("Required", `Box ${i + 1} must have at least one item`);
        }
        for (let j = 0; j < box.items.length; j++) {
          const item = box.items[j];
          if (!item.name || item.name.trim() === "") {
            return Alert.alert("Required", `Please enter a name for Item ${j + 1} in Box ${i + 1}`);
          }
        }
      }
    }
    if (currentStep === 2 && (!formData.sender || !formData.receiver)) return Alert.alert("Required", "Select Sender and Receiver");
    if (currentStep === 3 && (!formData.shipping_method_id || !formData.payment_method_id)) return Alert.alert("Required", "Select the shipment and payment method");
    if (currentStep === 5 && !formData.collected_by && !formData.collected_by_id) return Alert.alert("Required", "Select Collector");
    if (currentStep < totalSteps) setCurrentStep(currentStep + 1);
    else handleSubmitInvoice();
  };

  const renderStep = () => {
    switch(currentStep) {
      case 1: return <Step4Items data={formData} update={updateFormData} />;
      case 2: return <Step2Parties data={formData} update={updateFormData} />;
      case 3: return <Step3Shipment data={formData} update={updateFormData} />;
      case 4: return <Step5Charges data={formData} update={updateFormData} />;
      case 5: return <Step1Collection data={formData} update={updateFormData} />;
      case 6: return <Step6Review data={formData} />;
      default: return null;
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        
        {/* Global Progress Card matching UI exactly */}
        <View style={styles.topCardContainer}>
          <View style={styles.progressCard}>
            <View style={styles.invoiceRow}>
                <Text style={styles.invoiceLabel}>Invoice Number</Text>
                <View style={styles.invoiceBadge}>
                    <Text style={styles.invoiceBadgeText}>
                      {invoiceLoading ? 'Loading...' : formData.booking_no || 'Pending'}
                    </Text>
                </View>
            </View>
            <View style={styles.progressHeader}>
                <View style={styles.progressTitleBlock}>
                    <Text style={styles.progressTitle}>Create New Bill</Text>
                    <Text style={styles.progressSubtitle}>{stepTitles[currentStep - 1]}</Text>
                </View>
                <View style={styles.stepBadge}>
                    <Text style={styles.stepBadgeText}>Step {currentStep}/{totalSteps}</Text>
                </View>
            </View>
            <View style={styles.progressBarBg}>
                <View style={[styles.progressBarFill, { width: `${(currentStep/totalSteps)*100}%` }]} />
            </View>
          </View>
        </View>

        <ScrollView
          style={styles.contentContainer}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {renderStep()}

          {/* Footer aligned after step content */}
          <View style={styles.footer}>
          {currentStep > 1 && (
            <TouchableOpacity 
              style={[styles.btn, styles.backBtn]} 
              onPress={() => setCurrentStep(currentStep - 1)}
            >
              <MaterialCommunityIcons name="arrow-left" size={18} color="#374151" />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          )}
          
          <TouchableOpacity 
            style={[styles.btn, styles.nextBtn, currentStep === 1 && { flex: 1 }]} 
            onPress={handleNext} 
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff"/>
            ) : (
              <>
                <Text style={styles.nextBtnText}>{currentStep === totalSteps ? 'Submit Bill' : 'Next Step'}</Text>
                <MaterialCommunityIcons name={currentStep === totalSteps ? 'check' : 'arrow-right'} size={18} color="#fff" />
              </>
            )}
          </TouchableOpacity>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  topCardContainer: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  progressCard: {
      backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden',
      elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3,
  },
  invoiceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  invoiceLabel: { fontSize: 12, color: '#6B7280', fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, fontFamily: 'InstrumentSans-Regular' },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  progressTitleBlock: { flex: 1 },
  progressTitle: { fontSize: 16, color: '#111827', fontWeight: '500', fontFamily: 'InstrumentSans-Regular' },
  progressSubtitle: { fontSize: 12, color: '#6B7280', marginTop: 2, fontFamily: 'InstrumentSans-Regular' },
  invoiceBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#34339A', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  invoiceBadgeText: { color: '#fff', fontSize: 13, fontWeight: '700', fontFamily: 'InstrumentSans-Regular' },
  stepBadge: { backgroundColor: '#E0E7FF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  stepBadgeText: { color: '#312E81', fontSize: 12, fontWeight: '600', fontFamily: 'InstrumentSans-Regular' },
  progressBarBg: { height: 4, backgroundColor: '#E5E7EB', width: '100%' },
  progressBarFill: { height: '100%', backgroundColor: '#ed2624' },
  
  contentContainer: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 130, flexGrow: 1 },
  footer: { flexDirection: 'row', paddingTop: 16, paddingBottom: 8, backgroundColor: '#F9FAFB' },
  btn: { height: 50, borderRadius: 8, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8 },
  backBtn: { flex: 0.3, backgroundColor: '#fff', borderWidth: 1, borderColor: '#D1D5DB', marginRight: 10 },
  backBtnText: { color: '#374151', fontSize: 16, fontWeight: '500', fontFamily: 'InstrumentSans-Regular' },
  nextBtn: { flex: 0.7, backgroundColor: '#34339A' }, // Deep Indigo from UI
  nextBtnText: { color: '#fff', fontSize: 16, fontWeight: '500', fontFamily: 'InstrumentSans-Regular' }
});
