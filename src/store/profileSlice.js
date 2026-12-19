import { createSlice } from '@reduxjs/toolkit';

const profileSlice = createSlice({
  name: 'profile',
  initialState: {
    profile: null,
    loaded: false,
    optimisticXp: 0,
  },
  reducers: {
    setProfile(state, action) {
      state.profile = action.payload || null;
      state.loaded = true;
      state.optimisticXp = 0;
    },
    patchProfile(state, action) {
      if (!state.profile) return;
      state.profile = { ...state.profile, ...action.payload };
    },
    /** Optimistically add XP so the level bar reacts instantly. */
    addOptimisticXp(state, action) {
      const amount = Number(action.payload) || 0;
      if (!state.profile) return;
      state.profile.xp = Math.max(0, (Number(state.profile.xp) || 0) + amount);
      state.optimisticXp += amount;
    },
    rollbackOptimisticXp(state, action) {
      const amount = Number(action.payload) || 0;
      if (!state.profile) return;
      state.profile.xp = Math.max(0, (Number(state.profile.xp) || 0) - amount);
      state.optimisticXp = Math.max(0, state.optimisticXp - amount);
    },
    clearProfile(state) {
      state.profile = null;
      state.loaded = false;
      state.optimisticXp = 0;
    },
  },
});

export const { setProfile, patchProfile, addOptimisticXp, rollbackOptimisticXp, clearProfile } =
  profileSlice.actions;

export const selectProfile = (state) => state.profile.profile;
export const selectProfileState = (state) => state.profile;
export default profileSlice.reducer;
