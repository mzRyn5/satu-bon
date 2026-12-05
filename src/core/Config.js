/**
 * Config.js — Konfigurasi Global & Konstanta Sistem Satu Bon
 * Seluruh konstanta, skema tabel, dan enum dipusatkan di sini untuk mencegah magic string.
 */

const CONFIG = {
  APP_NAME: 'Satu Bon',
  TAGLINE: 'Semua bon, beres bareng.',
  VERSION: '2.0.0',
  PUBLIC_APP_URL: 'https://script.google.com/macros/s/AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy/exec',
  APP_LOGO_URL: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ff7a59' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z' fill='%23FFF8F5' stroke='%23ff7a59' stroke-width='1.8'/%3E%3Cline x1='8' y1='7' x2='16' y2='7' stroke='%232b2523' stroke-width='1.8'/%3E%3Cline x1='8' y1='11' x2='16' y2='11' stroke='%232b2523' stroke-width='1.8'/%3E%3Cline x1='8' y1='15' x2='13' y2='15' stroke='%23ff7a59' stroke-width='1.8'/%3E%3C/svg%3E",

  // Keys untuk ScriptProperties
  PROPERTIES: {
    SPREADSHEET_ID: 'SATU_BON_SHEET_ID',
    DEV_SPREADSHEET_ID: 'SATU_BON_DEV_SHEET_ID',
    PROD_SPREADSHEET_ID: 'SATU_BON_PROD_SHEET_ID',
    ROOT_FOLDER_ID: 'SATU_BON_ROOT_FOLDER_ID',
    DRIVE_FOLDER_ID: 'SATU_BON_DRIVE_FOLDER_ID',
    DEV_DRIVE_FOLDER_ID: 'SATU_BON_DEV_DRIVE_FOLDER_ID',
    PROD_DRIVE_FOLDER_ID: 'SATU_BON_PROD_DRIVE_FOLDER_ID',
    ENVIRONMENT: 'SATU_BON_ENVIRONMENT',
    SALT: 'SATU_BON_SECURITY_SALT',
    PRODUCTION_SETUP_COMPLETE: 'SATU_BON_PRODUCTION_SETUP_COMPLETE',
    PRODUCTION_SPREADSHEET_ID: 'SATU_BON_PRODUCTION_SPREADSHEET_ID',
    PREVIOUS_SPREADSHEET_ID: 'SATU_BON_PREVIOUS_SPREADSHEET_ID',
    INITIAL_ADMIN_EMAIL: 'SATU_BON_INITIAL_ADMIN_EMAIL',
    INITIAL_ADMIN_PASSWORD: 'SATU_BON_INITIAL_ADMIN_PASSWORD',
    GEMINI_API_KEY: 'GEMINI_API_KEY'
  },

  // Konfigurasi Drive & Bukti Transaksi
  STORAGE: {
    ROOT_FOLDER_NAME: 'Satu Bon',
    DEV_PROOFS_FOLDER_NAME: 'Bukti Transaksi (Dev)',
    PROD_PROOFS_FOLDER_NAME: 'Bukti Transaksi (Prod)',
    PROOFS_FOLDER_NAME: 'Bukti Transaksi',
    FOLDER_NAME: 'Satu Bon - Bukti Transaksi',
    MAX_FILE_SIZE_BYTES: 5 * 1024 * 1024, // 5 MB
    ALLOWED_MIME_TYPES: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf'
    ]
  },

  // Enum Roles
  ROLES: {
    USER: 'USER',
    SUPER_ADMIN: 'SUPER_ADMIN'
  },

  // Enum Status Akun
  USER_STATUS: {
    ACTIVE: 'ACTIVE',
    SUSPENDED: 'SUSPENDED',
    DELETED: 'DELETED'
  },

  // Enum Visibilitas Rekening
  BANK_VISIBILITY: {
    PRIVATE: 'PRIVATE',
    PUBLIC: 'PUBLIC'
  },

  // Enum Status Rekening
  BANK_STATUS: {
    ACTIVE: 'ACTIVE',
    DELETED: 'DELETED'
  },

  // Enum Status Grup
  GROUP_STATUS: {
    ACTIVE: 'ACTIVE',
    ARCHIVED: 'ARCHIVED'
  },

  // Enum Peran Anggota Grup
  MEMBER_ROLE: {
    OWNER: 'OWNER',
    MEMBER: 'MEMBER'
  },

  // Enum Status Keanggotaan
  MEMBER_STATUS: {
    ACTIVE: 'ACTIVE',
    LEFT: 'LEFT',
    REMOVED: 'REMOVED'
  },

  // Enum Status Pengeluaran (Bon)
  EXPENSE_STATUS: {
    ACTIVE: 'ACTIVE',
    CANCELLED: 'CANCELLED'
  },

  // Enum Metode Pembagian Bon
  SPLIT_METHOD: {
    EQUAL: 'EQUAL',
    RATIO: 'RATIO',
    FORMULA: 'FORMULA',
    MANUAL: 'MANUAL',
    ITEMIZED: 'ITEMIZED'
  },

  // Enum Status Reimburse
  REIMBURSEMENT_STATUS: {
    RECORDED: 'RECORDED',
    PAID: 'PAID',
    CANCELLED: 'CANCELLED'
  },

  // Enum Konten Panduan/Banner
  CONTENT_TYPE: {
    BANNER: 'BANNER',
    GUIDE_SLIDE: 'GUIDE_SLIDE'
  },
  CONTENT_STATUS: {
    ACTIVE: 'ACTIVE',
    INACTIVE: 'INACTIVE'
  },

  // Skema 6 Tabel Google Sheets Inti (V2 Direct P2P Streamlined)
  TABLES: {
    USERS: {
      name: 'USERS',
      columns: ['user_id', 'email', 'password_hash', 'auth_provider', 'auth_subject', 'display_name', 'role', 'status', 'created_at', 'updated_at']
    },
    BANK_ACCOUNTS: {
      name: 'BANK_ACCOUNTS',
      columns: ['bank_account_id', 'user_id', 'bank_name', 'account_holder', 'account_number', 'label', 'visibility', 'is_default', 'status', 'created_at', 'updated_at']
    },
    EXPENSES: {
      name: 'EXPENSES',
      columns: ['expense_id', 'group_id', 'title', 'description', 'category', 'total_amount', 'currency', 'payer_user_id', 'created_by_user_id', 'expense_date', 'split_method', 'formula_id', 'formula_snapshot', 'formula_inputs_json', 'status', 'cancelled_at', 'created_at', 'updated_at']
    },
    EXPENSE_SHARES: {
      name: 'EXPENSE_SHARES',
      columns: ['expense_share_id', 'expense_id', 'user_id', 'input_value', 'share_amount', 'created_at', 'updated_at']
    },
    REIMBURSEMENTS: {
      name: 'REIMBURSEMENTS',
      columns: ['reimbursement_id', 'group_id', 'from_user_id', 'to_user_id', 'amount', 'status', 'proof_drive_file_id', 'proof_file_name', 'paid_at', 'recorded_by_user_id', 'note', 'created_at', 'updated_at']
    },
    AUDIT_LOGS: {
      name: 'AUDIT_LOGS',
      columns: ['audit_id', 'actor_user_id', 'action', 'entity_type', 'entity_id', 'before_json', 'after_json', 'created_at']
    }
  }
};
