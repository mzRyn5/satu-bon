/**
 * GroupService.js — Kompatibilitas Legacy V1 untuk Satu Bon V2 Direct P2P
 */

const GroupService = {
  generateInviteCode() {
    return 'SB-V2';
  },

  createGroup(userId, name, description) {
    return {
      group_id: 'grp_direct_p2p',
      name: name || 'Satu Bon Direct P2P',
      description: description || ''
    };
  },

  getUserGroups(userId) {
    return [];
  },

  getGroupDetail(groupId, userId) {
    return {
      group: {
        group_id: groupId || 'direct_p2p',
        name: 'Satu Bon — Transaksi Direct P2P',
        description: 'Pembagian pengeluaran bersama'
      },
      members: []
    };
  },

  joinGroupByInviteCode(userId, inviteCode) {
    throw new Error('Fitur grup telah disederhanakan ke Direct P2P Split');
  },

  leaveGroup(userId, groupId) {
    return true;
  }
};
